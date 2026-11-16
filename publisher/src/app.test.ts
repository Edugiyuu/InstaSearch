import { afterAll, beforeAll, describe, expect, it } from '@jest/globals'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp } from './app.js'
import { unseal } from './crypto.js'
import { Publisher } from './services/publisher.js'
import { Schedules } from './services/schedules.js'
import { clock, FakeInstagram, FakeMedia, memoryStore, SECRET } from './testing/fakes.js'

/** Sobe o servidor de verdade numa porta livre e fala com ele por HTTP, como o PC vai falar. */
let server: Server
let base: string
let media: FakeMedia
let instagram: FakeInstagram
let rawToken: () => Promise<string>
const time = clock()

beforeAll(async () => {
  const { store, pool } = await memoryStore()
  media = new FakeMedia()
  instagram = new FakeInstagram()
  const publisher = new Publisher({ store, instagram, media, now: time.now, sleep: async () => undefined, log: () => undefined })
  const schedules = new Schedules(store, media, time.now, () => undefined)
  rawToken = async () => (await pool.query('SELECT access_token FROM account')).rows[0].access_token
  server = createApp({ schedules, publisher, secret: SECRET }).listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => new Promise(resolve => server.close(resolve)))

async function call(method: string, path: string, body?: unknown, secret: string | null = SECRET) {
  const response = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(secret ? { 'x-publisher-secret': secret } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, body: (await response.json()) as any }
}

const inOneHour = () => new Date(time.now().getTime() + 3_600_000).toISOString()
const video = (name: string) => ({
  projectId: name,
  videoUrl: `https://res.cloudinary.com/demo/video/upload/${name}.mp4`,
  cloudinaryPublicId: `instasearch-shorts/${name}`,
  caption: `Legenda de ${name}`,
  scheduledFor: inOneHour(),
})

describe('rotas do publicador', () => {
  it('/health responde sem segredo e não mostra nada da fila', async () => {
    const { status, body } = await call('GET', '/health', undefined, null)
    expect(status).toBe(200)
    expect(Object.keys(body).sort()).toEqual(['lastTickAt', 'lastTickError', 'ok'])
  })

  it('o resto exige o segredo certo', async () => {
    expect((await call('GET', '/schedules', undefined, null)).status).toBe(401)
    expect((await call('GET', '/schedules', undefined, 'segredo-errado')).status).toBe(401)
    expect((await call('GET', '/schedules')).status).toBe(200)
  })

  it('guarda o token cifrado e nunca o devolve', async () => {
    expect((await call('GET', '/account')).body.account.connected).toBe(false)
    const { body } = await call('PUT', '/account', { accountId: 'conta-1', accessToken: 'token-secreto' })
    expect(body.account).toEqual({ connected: true, accountId: 'conta-1', updatedAt: time.now().toISOString() })
    expect(JSON.stringify(body)).not.toContain('token-secreto')
    const stored = await rawToken()
    expect(stored).not.toContain('token-secreto')
    expect(unseal(stored, SECRET)).toBe('token-secreto')
    expect(unseal(stored, 'outro-segredo-com-mais-de-24-caracteres')).toBeNull()
  })

  it('agenda, lista e recusa o mesmo projeto duas vezes', async () => {
    const created = await call('POST', '/schedules', video('a'))
    expect(created.status).toBe(201)
    expect(created.body.schedule.status).toBe('pendente')
    expect((await call('GET', '/schedules')).body.schedules.map((s: any) => s.projectId)).toContain('a')
    const again = await call('POST', '/schedules', video('a'))
    expect(again.status).toBe(409)
    expect(again.body.error.code).toBe('ALREADY_SCHEDULED')
  })

  it('recusa agendamento incompleto, data inválida e vídeo sem https', async () => {
    expect((await call('POST', '/schedules', { ...video('b'), caption: '' })).status).toBe(400)
    expect((await call('POST', '/schedules', { ...video('b'), scheduledFor: 'amanhã' })).status).toBe(400)
    expect((await call('POST', '/schedules', { ...video('b'), videoUrl: 'http://exemplo.com/v.mp4' })).status).toBe(400)
    expect((await call('GET', '/schedules/nao-existe')).status).toBe(404)
  })

  it('trocar o vídeo apaga o antigo do Cloudinary e descarta o container', async () => {
    const { body } = await call('POST', '/schedules', video('c'))
    const changed = await call('PATCH', `/schedules/${body.schedule.id}`, {
      videoUrl: 'https://res.cloudinary.com/demo/video/upload/c2.mp4',
      cloudinaryPublicId: 'instasearch-shorts/c2',
    })
    expect(changed.status).toBe(200)
    expect(changed.body.schedule.cloudinaryPublicId).toBe('instasearch-shorts/c2')
    expect(media.destroyed).toContain('instasearch-shorts/c')
    expect((await call('PATCH', `/schedules/${body.schedule.id}`, {})).status).toBe(400)
  })

  it('cancelar apaga o vídeo e libera o projeto para agendar de novo', async () => {
    const { body } = await call('POST', '/schedules', video('d'))
    const cancelled = await call('DELETE', `/schedules/${body.schedule.id}`)
    expect(cancelled.body.schedule.status).toBe('cancelado')
    expect(media.destroyed).toContain('instasearch-shorts/d')
    expect((await call('DELETE', `/schedules/${body.schedule.id}`)).status).toBe(409)
    expect((await call('POST', '/schedules', video('d'))).status).toBe(201)
  })

  it('agendar para agora publica sem esperar a conferência de 1 minuto', async () => {
    const { body } = await call('POST', '/schedules', { ...video('e'), scheduledFor: time.now().toISOString() })
    let schedule = body.schedule
    for (let i = 0; i < 50 && schedule.status !== 'publicado'; i++) {
      await new Promise(resolve => setTimeout(resolve, 20))
      schedule = (await call('GET', `/schedules/${schedule.id}`)).body.schedule
    }
    expect(schedule.status).toBe('publicado')
    expect(instagram.created.map(c => c.caption)).toEqual(['Legenda de e'])
    // publicado não muda nem cancela
    expect((await call('PATCH', `/schedules/${schedule.id}`, { scheduledFor: inOneHour() })).status).toBe(409)
  })
})

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PublisherClient, PublisherError, publisherConfig } from './client.js'

/** Um publicador de mentira, local: responde o que o teste mandar e anota o que recebeu. */
let server: Server
let client: PublisherClient
let reply: { status: number; body: unknown } = { status: 200, body: {} }
let seen: { method: string; url: string; secret?: string; body: string }[] = []

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', chunk => (body += chunk))
    req.on('end', () => {
      seen.push({ method: req.method!, url: req.url!, secret: req.headers['x-publisher-secret'] as string, body })
      res.writeHead(reply.status, { 'content-type': 'application/json' }).end(JSON.stringify(reply.body))
    })
  })
  await new Promise<void>(resolve => server.listen(0, resolve))
  client = new PublisherClient({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, secret: 'segredo' })
})

afterAll(() => new Promise(resolve => server.close(resolve)))

async function failure(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return error as PublisherError
  }
  throw new Error('era para ter falhado')
}

describe('publisherConfig', () => {
  it('precisa da URL e do segredo, e tira a barra do fim', () => {
    expect(publisherConfig({})).toBeNull()
    expect(publisherConfig({ PUBLISHER_URL: 'https://x.onrender.com' })).toBeNull()
    expect(publisherConfig({ PUBLISHER_URL: 'https://x.onrender.com/', PUBLISHER_SECRET: ' s ' })).toEqual({ url: 'https://x.onrender.com', secret: 's' })
  })
})

describe('PublisherClient', () => {
  it('manda o segredo no cabeçalho e o corpo em JSON', async () => {
    seen = []
    reply = { status: 201, body: { schedule: { id: 'a1' } } }
    const created = await client.create({ projectId: 'p1', videoUrl: 'https://v', cloudinaryPublicId: 'c', caption: 'L', scheduledFor: '2026-11-17T18:00:00.000Z' })
    expect(created.id).toBe('a1')
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/schedules', secret: 'segredo' })
    expect(JSON.parse(seen[0].body).projectId).toBe('p1')
  })

  it('escapa o id na URL', async () => {
    seen = []
    reply = { status: 200, body: { schedule: { id: 'a/b' } } }
    await client.cancel('a/b')
    expect(seen[0]).toMatchObject({ method: 'DELETE', url: '/schedules/a%2Fb' })
  })

  it('erro do publicador: repassa a mensagem, o código e o status', async () => {
    reply = { status: 409, body: { error: { code: 'ALREADY_SCHEDULED', message: 'Este vídeo já está agendado.' } } }
    const error = await failure(client.list())
    expect(error).toBeInstanceOf(PublisherError)
    expect(error.status).toBe(409)
    expect(error.statusCode).toBe(409)
    expect(error.code).toBe('ALREADY_SCHEDULED')
    expect(error.message).toBe('Publicador: Este vídeo já está agendado.')
  })

  it('erro 5xx do publicador vira 502 para o app', async () => {
    reply = { status: 500, body: {} }
    expect((await failure(client.list())).statusCode).toBe(502)
  })

  it('publicador fora do ar: status 0 e 503 para o app', async () => {
    const offline = new PublisherClient({ url: 'http://127.0.0.1:1', secret: 'segredo' })
    const error = await failure(offline.list())
    expect(error.status).toBe(0)
    expect(error.statusCode).toBe(503)
    expect(error.code).toBe('PUBLISHER_OFFLINE')
  })
})

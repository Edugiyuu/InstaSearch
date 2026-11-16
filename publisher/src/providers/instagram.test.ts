import { afterAll, beforeAll, describe, expect, it } from '@jest/globals'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PublishError } from '../errors.js'
import { GraphInstagram } from './instagram.js'

/** Uma Graph API de mentira, local: devolve o que o teste mandar e anota o que recebeu. */
let server: Server
let instagram: GraphInstagram
let reply: { status: number; body: unknown } = { status: 200, body: {} }
let seen: { method: string; url: string; body: string }[] = []

const account = { accountId: 'conta-1', accessToken: 'token-secreto', updatedAt: '' }

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', chunk => (body += chunk))
    req.on('end', () => {
      seen.push({ method: req.method!, url: req.url!, body })
      res.writeHead(reply.status, { 'content-type': 'application/json' }).end(JSON.stringify(reply.body))
    })
  })
  await new Promise<void>(resolve => server.listen(0, resolve))
  instagram = new GraphInstagram(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v23.0`)
})

afterAll(() => new Promise(resolve => server.close(resolve)))

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    return error as PublishError
  }
  throw new Error('era para ter falhado')
}

describe('GraphInstagram', () => {
  it('cria o container com o token no corpo, e não na URL', async () => {
    seen = []
    reply = { status: 200, body: { id: '123' } }
    expect(await instagram.createContainer(account, 'https://exemplo.com/v.mp4', 'Olá, mundo')).toBe('123')
    expect(seen[0].method).toBe('POST')
    expect(seen[0].url).toBe('/v23.0/conta-1/media')
    const sent = new URLSearchParams(seen[0].body)
    expect(sent.get('media_type')).toBe('REELS')
    expect(sent.get('video_url')).toBe('https://exemplo.com/v.mp4')
    expect(sent.get('caption')).toBe('Olá, mundo')
    expect(sent.get('access_token')).toBe('token-secreto')
  })

  it('lê o estado do container', async () => {
    reply = { status: 200, body: { status_code: 'IN_PROGRESS', status: 'In Progress' } }
    expect(await instagram.containerStatus(account, '123')).toEqual({ code: 'IN_PROGRESS', detail: 'In Progress' })
  })

  it('acha o post pela legenda entre os recentes', async () => {
    reply = { status: 200, body: { data: [{ id: '1', caption: 'outra' }, { id: '2', caption: 'Olá, mundo ', permalink: 'https://instagram.com/reel/2/' }] } }
    expect(await instagram.findByCaption(account, 'Olá, mundo')).toEqual({ id: '2', permalink: 'https://instagram.com/reel/2/' })
    expect(await instagram.findByCaption(account, 'não existe')).toBeNull()
  })

  it('erro da Meta (token vencido): definitivo, com a mensagem dela e sem o token', async () => {
    reply = { status: 400, body: { error: { message: 'Error validating access token', code: 190 } } }
    const error = await failure(instagram.publish(account, '123'))
    expect(error).toBeInstanceOf(PublishError)
    expect(error.transient).toBe(false)
    expect(error.message).toBe('Instagram: Error validating access token')
    expect(error.message).not.toContain('token-secreto')
  })

  it('5xx e is_transient: vale tentar de novo', async () => {
    reply = { status: 503, body: {} }
    expect((await failure(instagram.publish(account, '123'))).transient).toBe(true)
    reply = { status: 400, body: { error: { message: 'Tente mais tarde', is_transient: true } } }
    expect((await failure(instagram.publish(account, '123'))).transient).toBe(true)
  })

  it('sem rede: vale tentar de novo, e o erro não traz a URL com o token', async () => {
    const offline = new GraphInstagram('http://127.0.0.1:1/v23.0')
    const error = await failure(offline.containerStatus(account, '123'))
    expect(error.transient).toBe(true)
    expect(error.message).not.toContain('token-secreto')
  })
})

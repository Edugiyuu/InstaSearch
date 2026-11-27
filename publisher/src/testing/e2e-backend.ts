/**
 * Conferência de ponta a ponta, rodada à mão: o publicador de verdade (com banco em memória e
 * Instagram falso) recebe os pedidos do cliente do backend, como vai ser com o Render.
 *   npm --prefix publisher run e2e
 */

import type { AddressInfo } from 'node:net'
import { PublisherClient } from '../../../backend/src/services/publisher/client.js'
import { reconcile } from '../../../backend/src/services/shorts/schedule.js'
import { createApp } from '../app.js'
import { Publisher } from '../services/publisher.js'
import { Schedules } from '../services/schedules.js'
import { FakeInstagram, FakeMedia, memoryStore, SECRET } from './fakes.js'

const { store } = await memoryStore()
const instagram = new FakeInstagram()
const media = new FakeMedia()
const publisher = new Publisher({ store, instagram, media, sleep: async () => undefined, log: () => undefined })
const server = createApp({ schedules: new Schedules(store, media, undefined, () => undefined), publisher, secret: SECRET }).listen(0)
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
const client = new PublisherClient({ url, secret: SECRET })

const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FALHOU'} ${what}`)
  if (!ok) process.exitCode = 1
}

await client.setAccount('conta-1', 'token-1')
const project = { id: 'projeto-1', title: 'Vídeo', status: 'salvo', render: { file: 'v.mp4', key: 'k1', at: '' } } as any

const later = await client.create({
  projectId: 'projeto-1', videoUrl: 'https://res.cloudinary.com/demo/v.mp4', cloudinaryPublicId: 'instasearch-agendados/v',
  caption: 'Legenda', scheduledFor: new Date(Date.now() + 3_600_000).toISOString(),
})
check(later.status === 'pendente', 'agendar para daqui a 1 hora fica pendente')

const adopted = reconcile(project, await client.list())
check(adopted.kind === 'update' && adopted.kind === 'update' && adopted.scheduled.id === later.id, 'a sincronização adota o agendamento que o PC não conhecia')
const withLocal = { ...project, scheduled: adopted.kind === 'update' ? adopted.scheduled : undefined, status: 'agendado' }

const duplicate = await client.create({ ...later, scheduledFor: later.scheduledFor }).catch(error => error)
check(duplicate.status === 409, 'agendar o mesmo projeto de novo dá 409')

// publicar agora = mudar a hora para agora
await client.update(later.id, { scheduledFor: new Date().toISOString() })
let current = await client.get(later.id)
for (let i = 0; i < 50 && current.status !== 'publicado'; i++) {
  await new Promise(resolve => setTimeout(resolve, 20))
  current = await client.get(later.id)
}
check(current.status === 'publicado' && !!current.permalink, 'mudar a hora para agora publica na hora')
check(instagram.published.length === 1, 'o Instagram recebeu um post só')
check(media.destroyed.includes('instasearch-agendados/v'), 'o vídeo saiu do Cloudinary')

const synced = reconcile(withLocal, await client.list())
check(synced.kind === 'published' && synced.permalink === current.permalink, 'a sincronização marca o projeto como publicado, com o link')

const cancelAfter = await client.cancel(later.id).catch(error => error)
check(cancelAfter.status === 409, 'cancelar o que já saiu dá 409')

server.close()

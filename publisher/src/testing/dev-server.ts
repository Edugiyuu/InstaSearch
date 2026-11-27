/**
 * Publicador local para testar a tela de agendamento sem o Render nem o Supabase:
 * banco em memória (some ao fechar) e um Instagram falso, que finge publicar e
 * NÃO posta nada. O Cloudinary é o de verdade, para apagar o vídeo que o backend sobe.
 *
 *   npm --prefix publisher run dev:local
 *
 * No backend: PUBLISHER_URL=http://localhost:3100 e PUBLISHER_SECRET igual ao daqui.
 */

import { createApp } from '../app.js'
import { CloudinaryHost } from '../providers/mediaHost.js'
import { Publisher } from '../services/publisher.js'
import { Schedules } from '../services/schedules.js'
import { FakeInstagram, FakeMedia, memoryStore, SECRET } from './fakes.js'

const PORT = Number(process.env.PORT) || 3100
const secret = process.env.PUBLISHER_SECRET || SECRET

/** Como o de verdade: o vídeo leva alguns segundos "processando" antes de publicar. */
class SlowInstagram extends FakeInstagram {
  private checks = new Map<string, number>()
  async containerStatus(account: unknown, containerId: string) {
    const n = (this.checks.get(containerId) ?? 0) + 1
    this.checks.set(containerId, n)
    return n < 3 ? { code: 'IN_PROGRESS' as const } : super.containerStatus(account, containerId)
  }
  async permalink() {
    return null
  }
  async findByCaption() {
    return null
  }
}

const { CLOUDINARY_CLOUD_NAME: cloudName, CLOUDINARY_API_KEY: apiKey, CLOUDINARY_API_SECRET: apiSecret } = process.env
const media = cloudName && apiKey && apiSecret ? new CloudinaryHost({ cloudName, apiKey, apiSecret }) : new FakeMedia()

const { store } = await memoryStore(secret)
const publisher = new Publisher({ store, instagram: new SlowInstagram(), media })
createApp({ schedules: new Schedules(store, media), publisher, secret }).listen(PORT, () => {
  console.log(`Publicador LOCAL (Instagram falso, nada é postado) na porta ${PORT}`)
})
setInterval(() => void publisher.tick(), 10_000)

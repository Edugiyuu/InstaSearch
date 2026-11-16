/**
 * Peças de teste: um Postgres em memória (pg-mem), que roda o SQL de verdade do store,
 * e um Instagram e um Cloudinary falsos, que só anotam o que foi pedido.
 */

import { newDb } from 'pg-mem'
import { PublishError } from '../errors.js'
import type { ContainerCode, InstagramProvider } from '../providers/instagram.js'
import type { MediaHost } from '../providers/mediaHost.js'
import { Store } from '../storage/store.js'

export const SECRET = 'segredo-de-teste-com-mais-de-24-caracteres'

export async function memoryStore(secret = SECRET) {
  const { Pool } = newDb().adapters.createPg()
  const pool = new Pool()
  const store = new Store(pool, secret)
  await store.migrate()
  return { store, pool }
}

/** Um relógio que o teste adianta à mão. */
export function clock(start = '2026-11-16T12:00:00.000Z') {
  let current = new Date(start).getTime()
  return {
    now: () => new Date(current),
    advance: (ms: number) => {
      current += ms
    },
  }
}

export class FakeInstagram implements InstagramProvider {
  created: { id: string; videoUrl: string; caption: string }[] = []
  published: string[] = []
  /** o estado de cada container; o padrão é FINISHED */
  status = new Map<string, ContainerCode>()
  /** erros a lançar nas próximas chamadas de cada método, em ordem */
  failures: Partial<Record<'createContainer' | 'publish', PublishError[]>> = {}
  /** se true, o `publish` publica de verdade e depois lança erro (a resposta "se perdeu") */
  loseResponse = false

  private fail(method: 'createContainer' | 'publish') {
    const error = this.failures[method]?.shift()
    if (error) throw error
  }

  async createContainer(_account: unknown, videoUrl: string, caption: string) {
    this.fail('createContainer')
    const id = `container-${this.created.length + 1}`
    this.created.push({ id, videoUrl, caption })
    return id
  }

  async containerStatus(_account: unknown, containerId: string) {
    return { code: this.status.get(containerId) ?? ('FINISHED' as ContainerCode) }
  }

  async publish(_account: unknown, containerId: string) {
    this.fail('publish')
    this.published.push(containerId)
    this.status.set(containerId, 'PUBLISHED')
    if (this.loseResponse) throw new PublishError('Sem resposta do Instagram (TimeoutError).', true)
    return `media-${this.published.length}`
  }

  async permalink(_account: unknown, mediaId: string) {
    return `https://www.instagram.com/reel/${mediaId}/`
  }

  async findByCaption(_account: unknown, caption: string) {
    const index = this.created.findIndex(c => c.caption === caption && this.published.includes(c.id))
    return index < 0 ? null : { id: 'media-achada', permalink: 'https://www.instagram.com/reel/media-achada/' }
  }
}

export class FakeMedia implements MediaHost {
  destroyed: string[] = []
  async destroy(publicId: string) {
    this.destroyed.push(publicId)
  }
}

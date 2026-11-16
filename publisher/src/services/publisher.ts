import { PublishError } from '../errors.js'
import type { InstagramProvider } from '../providers/instagram.js'
import type { MediaHost } from '../providers/mediaHost.js'
import type { Store } from '../storage/store.js'
import type { Account, Schedule } from '../types.js'

/** Um item parado em `publicando` há mais que isto é de um processo que caiu. */
export const STALE_MS = 15 * 60_000
/** Quantas vezes um erro passageiro (rede, Instagram fora do ar) é tentado de novo. */
export const MAX_ATTEMPTS = 3
/** Espera do processamento do vídeo no Instagram: 60 consultas a cada 5 s = 5 min. */
const POLL_MS = 5_000
const POLL_MAX = 60

export interface PublisherDeps {
  store: Store
  instagram: InstagramProvider
  media: MediaHost
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
  log?: (message: string) => void
}

/**
 * O laço que publica: a cada conferência (`tick`), publica o que venceu e retoma o que
 * ficou pela metade. O que impede o post duplicado está em três lugares: o `claim` do
 * store (um processo só pega o item), o id do container guardado antes de publicar e a
 * consulta do estado desse container antes de qualquer nova tentativa.
 */
export class Publisher {
  private store: Store
  private instagram: InstagramProvider
  private media: MediaHost
  private now: () => Date
  private sleep: (ms: number) => Promise<void>
  private log: (message: string) => void
  private running = false

  /** Para o `/health`: quando foi a última conferência e se ela deu erro. */
  lastTickAt: string | null = null
  lastTickError: string | null = null

  constructor(deps: PublisherDeps) {
    this.store = deps.store
    this.instagram = deps.instagram
    this.media = deps.media
    this.now = deps.now ?? (() => new Date())
    this.sleep = deps.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
    this.log = deps.log ?? console.log
  }

  /** Uma conferência da fila. Se a anterior ainda está rodando, esta não faz nada. */
  async tick(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      const staleBefore = new Date(this.now().getTime() - STALE_MS)
      for (const item of await this.store.stale(staleBefore)) {
        const mine = await this.store.reclaim(item.id, staleBefore, this.now())
        if (mine) await this.run(mine)
      }
      for (const item of await this.store.due(this.now())) {
        const mine = await this.store.claim(item.id, this.now())
        if (mine) await this.run(mine)
      }
      this.lastTickError = null
    } catch (error: any) {
      // erro aqui é do banco, não de um item: fica no /health para o app mostrar
      this.lastTickError = error?.message || String(error)
      this.log(`Erro ao conferir a fila: ${this.lastTickError}`)
    } finally {
      this.lastTickAt = this.now().toISOString()
      this.running = false
    }
  }

  /** Publica um item já pego e grava como terminou. */
  private async run(item: Schedule) {
    try {
      await this.publish(item)
      this.log(`Publicado: ${item.id} (projeto ${item.projectId})`)
    } catch (error: any) {
      const message = error?.message || String(error)
      const retry = error instanceof PublishError && error.transient && item.attempts < MAX_ATTEMPTS
      // de volta a `pendente`, a próxima conferência tenta de novo com o mesmo container
      await this.store.patch(item.id, { status: retry ? 'pendente' : 'falhou', error: message }, this.now())
      this.log(`${retry ? 'Vou tentar de novo' : 'Falhou'}: ${item.id}: ${message}`)
    }
  }

  private async publish(item: Schedule) {
    const account = await this.store.getAccount()
    if (!account) throw new PublishError('O publicador está sem o token do Instagram. Abra o app no PC com a conta conectada.')

    let containerId = item.containerId ?? (await this.newContainer(account, item))
    let state = await this.waitContainer(account, containerId)
    if (state === 'EXPIRED') {
      // sobrou de uma tentativa de mais de 24 horas atrás: o Instagram baixa o vídeo de novo
      containerId = await this.newContainer(account, item)
      state = await this.waitContainer(account, containerId)
      if (state === 'EXPIRED') throw new PublishError('O Instagram expirou o vídeo antes de publicar.')
    }

    let mediaId: string | null = null
    let permalink: string | null = null
    if (state === 'FINISHED') {
      try {
        mediaId = await this.instagram.publish(account, containerId)
      } catch (error) {
        // a resposta pode ter se perdido depois de o Instagram publicar: confere antes de desistir
        const after = await this.instagram.containerStatus(account, containerId).catch(() => null)
        if (after?.code !== 'PUBLISHED') throw error
      }
    }
    if (mediaId) {
      permalink = await this.instagram.permalink(account, mediaId).catch(() => null)
    } else {
      // já estava publicado (queda no meio, ou resposta perdida): acha o post pela legenda
      const found = await this.instagram.findByCaption(account, item.caption).catch(() => null)
      mediaId = found?.id ?? null
      permalink = found?.permalink ?? null
    }

    const now = this.now()
    await this.store.patch(item.id, { status: 'publicado', mediaId, permalink, error: null, publishedAt: now.toISOString() }, now)
    // o Instagram já copiou o vídeo: não precisa mais dele no Cloudinary
    await this.media.destroy(item.cloudinaryPublicId).catch((error: Error) => this.log(`Não apaguei ${item.cloudinaryPublicId} do Cloudinary: ${error.message}`))
  }

  /** Cria o container e guarda o id na hora, antes de qualquer outra coisa. */
  private async newContainer(account: Account, item: Schedule) {
    const containerId = await this.instagram.createContainer(account, item.videoUrl, item.caption)
    await this.store.patch(item.id, { containerId }, this.now())
    return containerId
  }

  /** Espera o Instagram processar o vídeo. Devolve o estado em que a espera acabou. */
  private async waitContainer(account: Account, containerId: string): Promise<'FINISHED' | 'PUBLISHED' | 'EXPIRED'> {
    for (let attempt = 0; attempt < POLL_MAX; attempt++) {
      const { code, detail } = await this.instagram.containerStatus(account, containerId)
      if (code === 'FINISHED' || code === 'PUBLISHED' || code === 'EXPIRED') return code
      if (code === 'ERROR') throw new PublishError(`O Instagram recusou o vídeo${detail ? `: ${detail}` : '.'}`)
      await this.sleep(POLL_MS)
    }
    throw new PublishError('O Instagram ainda está processando o vídeo.', true)
  }
}

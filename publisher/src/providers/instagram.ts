import { PublishError } from '../errors.js'
import type { Account } from '../types.js'

/** Os estados que a Graph API devolve para um container de Reel. */
export type ContainerCode = 'IN_PROGRESS' | 'FINISHED' | 'PUBLISHED' | 'ERROR' | 'EXPIRED'

export interface InstagramProvider {
  /** Pede ao Instagram para baixar o vídeo da URL; devolve o id do container. */
  createContainer(account: Account, videoUrl: string, caption: string): Promise<string>
  containerStatus(account: Account, containerId: string): Promise<{ code: ContainerCode; detail?: string }>
  /** Publica o container pronto; devolve o id da mídia. */
  publish(account: Account, containerId: string): Promise<string>
  permalink(account: Account, mediaId: string): Promise<string | null>
  /** Procura, entre os posts mais recentes, o que tem esta legenda. */
  findByCaption(account: Account, caption: string): Promise<{ id: string; permalink: string | null } | null>
}

/** O Instagram pela Graph API da Meta, com o `fetch` do Node. */
export class GraphInstagram implements InstagramProvider {
  constructor(private baseUrl: string) {}

  /**
   * Uma chamada à Graph API. No POST o token vai no corpo, e não na URL, para não aparecer
   * em log de endereço. Rede fora, 5xx e `is_transient` viram erro "vale tentar de novo".
   */
  private async call(method: 'GET' | 'POST', path: string, account: Account, params: Record<string, string>) {
    const query = new URLSearchParams({ ...params, access_token: account.accessToken })
    const url = `${this.baseUrl}/${path}${method === 'GET' ? `?${query}` : ''}`
    let response: Response
    try {
      response = await fetch(url, {
        method,
        body: method === 'POST' ? query : undefined,
        signal: AbortSignal.timeout(30_000),
      })
    } catch (error: any) {
      // a mensagem do fetch pode trazer a URL (com o token, no GET): não vai para o erro
      throw new PublishError(`Sem resposta do Instagram (${error?.name || 'erro de rede'}).`, true)
    }
    const body: any = await response.json().catch(() => ({}))
    if (!response.ok || body.error) {
      const message = body.error?.error_user_msg || body.error?.message || `HTTP ${response.status}`
      throw new PublishError(`Instagram: ${message}`, response.status >= 500 || body.error?.is_transient === true)
    }
    return body
  }

  async createContainer(account: Account, videoUrl: string, caption: string) {
    const body = await this.call('POST', `${account.accountId}/media`, account, {
      media_type: 'REELS',
      video_url: videoUrl,
      caption,
      share_to_feed: 'true',
    })
    return String(body.id)
  }

  async containerStatus(account: Account, containerId: string) {
    const body = await this.call('GET', containerId, account, { fields: 'status_code,status' })
    return { code: body.status_code as ContainerCode, detail: body.status as string | undefined }
  }

  async publish(account: Account, containerId: string) {
    const body = await this.call('POST', `${account.accountId}/media_publish`, account, { creation_id: containerId })
    return String(body.id)
  }

  async permalink(account: Account, mediaId: string) {
    const body = await this.call('GET', mediaId, account, { fields: 'permalink' })
    return (body.permalink as string | undefined) ?? null
  }

  async findByCaption(account: Account, caption: string) {
    const body = await this.call('GET', `${account.accountId}/media`, account, { fields: 'id,caption,permalink', limit: '10' })
    const match = (body.data as any[] | undefined)?.find(media => (media.caption ?? '').trim() === caption.trim())
    return match ? { id: String(match.id), permalink: (match.permalink as string | undefined) ?? null } : null
  }
}

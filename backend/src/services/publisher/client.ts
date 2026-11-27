/**
 * Cliente do publicador (ADR 0043): o serviço no Render que publica na hora marcada.
 * O backend do PC fala com ele por HTTP, com o PUBLISHER_SECRET no cabeçalho.
 */

import { AppError } from '../../middleware/errorHandler.js'

/** Os estados de um agendamento no publicador. */
export type RemoteStatus = 'pendente' | 'publicando' | 'publicado' | 'falhou' | 'cancelado'

/** Um agendamento como o publicador devolve (os campos que o PC usa). */
export interface RemoteSchedule {
  id: string
  projectId: string
  videoUrl: string
  cloudinaryPublicId: string
  caption: string
  scheduledFor: string
  status: RemoteStatus
  mediaId: string | null
  permalink: string | null
  error: string | null
  attempts: number
  publishedAt: string | null
}

export interface NewRemoteSchedule {
  projectId: string
  videoUrl: string
  cloudinaryPublicId: string
  caption: string
  scheduledFor: string
}

export type RemoteChanges = Partial<Pick<NewRemoteSchedule, 'videoUrl' | 'cloudinaryPublicId' | 'caption' | 'scheduledFor'>>

export interface PublisherConfig {
  url: string
  secret: string
}

/** Lê PUBLISHER_URL e PUBLISHER_SECRET; `null` quando o publicador não foi configurado. */
export function publisherConfig(env: NodeJS.ProcessEnv = process.env): PublisherConfig | null {
  const url = env.PUBLISHER_URL?.trim().replace(/\/+$/, '')
  const secret = env.PUBLISHER_SECRET?.trim()
  return url && secret ? { url, secret } : null
}

/**
 * Erro vindo do publicador. `status` é o HTTP da resposta, ou 0 quando ele nem respondeu
 * (fora do ar, ou dormindo no Render grátis e demorando para acordar).
 */
export class PublisherError extends AppError {
  constructor(message: string, public status: number, code?: string) {
    // quando o publicador não responde, para o app é um 503; quando responde com erro, repassa
    super(message, status === 0 ? 503 : status >= 500 ? 502 : status, code ?? 'PUBLISHER_ERROR')
  }
}

/** O publicador acorda em ~1 minuto no Render grátis; mais que isso, desiste. */
const TIMEOUT_MS = 90_000

export class PublisherClient {
  constructor(private config: PublisherConfig) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response
    try {
      response = await fetch(this.config.url + path, {
        method,
        headers: { 'content-type': 'application/json', 'x-publisher-secret': this.config.secret },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (error: any) {
      throw new PublisherError(`O publicador não respondeu (${error?.name || 'erro de rede'}). Confira o PUBLISHER_URL e se o serviço está no ar.`, 0, 'PUBLISHER_OFFLINE')
    }
    const data: any = await response.json().catch(() => ({}))
    if (!response.ok) {
      const message = data?.error?.message || `HTTP ${response.status}`
      throw new PublisherError(`Publicador: ${message}`, response.status, data?.error?.code)
    }
    return data as T
  }

  async setAccount(accountId: string, accessToken: string) {
    await this.call('PUT', '/account', { accountId, accessToken })
  }

  async list(): Promise<RemoteSchedule[]> {
    return (await this.call<{ schedules: RemoteSchedule[] }>('GET', '/schedules')).schedules
  }

  async get(id: string): Promise<RemoteSchedule> {
    return (await this.call<{ schedule: RemoteSchedule }>('GET', `/schedules/${encodeURIComponent(id)}`)).schedule
  }

  async create(input: NewRemoteSchedule): Promise<RemoteSchedule> {
    return (await this.call<{ schedule: RemoteSchedule }>('POST', '/schedules', input)).schedule
  }

  async update(id: string, changes: RemoteChanges): Promise<RemoteSchedule> {
    return (await this.call<{ schedule: RemoteSchedule }>('PATCH', `/schedules/${encodeURIComponent(id)}`, changes)).schedule
  }

  async cancel(id: string): Promise<RemoteSchedule> {
    return (await this.call<{ schedule: RemoteSchedule }>('DELETE', `/schedules/${encodeURIComponent(id)}`)).schedule
  }
}

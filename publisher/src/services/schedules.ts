import { AppError } from '../errors.js'
import type { MediaHost } from '../providers/mediaHost.js'
import type { SchedulePatch, Store } from '../storage/store.js'
import type { NewSchedule, Schedule } from '../types.js'

/** O Instagram corta a legenda em 2.200 caracteres. */
const CAPTION_MAX = 2200

type Body = Record<string, unknown>

function asBody(value: unknown): Body {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError('O corpo do pedido precisa ser um objeto JSON.', 400, 'BAD_BODY')
  return value as Body
}

function text(body: Body, field: string, max: number): string {
  const value = body[field]
  if (typeof value !== 'string' || !value.trim()) throw new AppError(`Falta o campo "${field}".`, 400, 'BAD_FIELD')
  if (value.length > max) throw new AppError(`O campo "${field}" passa de ${max} caracteres.`, 400, 'BAD_FIELD')
  return value.trim()
}

function date(body: Body, field: string): string {
  const parsed = new Date(text(body, field, 40))
  if (Number.isNaN(parsed.getTime())) throw new AppError(`O campo "${field}" não é uma data válida (use ISO 8601).`, 400, 'BAD_FIELD')
  return parsed.toISOString()
}

/** O Instagram só baixa por HTTPS; recusar aqui dá o erro na hora de agendar, e não na de publicar. */
function videoUrl(body: Body): string {
  const value = text(body, 'videoUrl', 2000)
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new AppError('O campo "videoUrl" não é uma URL.', 400, 'BAD_FIELD')
  }
  if (url.protocol !== 'https:') throw new AppError('O campo "videoUrl" precisa ser https.', 400, 'BAD_FIELD')
  return value
}

/** As regras da fila: o que pode ser agendado, mudado e cancelado, e em que estado. */
export class Schedules {
  constructor(
    private store: Store,
    private media: MediaHost,
    private now: () => Date = () => new Date(),
    private log: (message: string) => void = console.log,
  ) {}

  async create(input: unknown): Promise<Schedule> {
    const body = asBody(input)
    const schedule: NewSchedule = {
      projectId: text(body, 'projectId', 200),
      videoUrl: videoUrl(body),
      cloudinaryPublicId: text(body, 'cloudinaryPublicId', 500),
      caption: text(body, 'caption', CAPTION_MAX),
      scheduledFor: date(body, 'scheduledFor'),
    }
    // um projeto agendado duas vezes viraria dois posts iguais
    const active = await this.store.activeForProject(schedule.projectId)
    if (active) throw new AppError('Este vídeo já está agendado. Mude ou cancele o agendamento que existe.', 409, 'ALREADY_SCHEDULED')
    return this.store.insert(schedule, this.now())
  }

  list() {
    return this.store.list()
  }

  async get(id: string): Promise<Schedule> {
    const schedule = await this.store.get(id)
    if (!schedule) throw new AppError('Agendamento não encontrado.', 404, 'NOT_FOUND')
    return schedule
  }

  /**
   * Muda a hora, a legenda ou o vídeo. Só vale para o que ainda não saiu (`pendente`) ou
   * não deu certo (`falhou`), e o item volta a `pendente` com as tentativas zeradas:
   * é assim que se tenta de novo um que falhou e que se publica agora (hora = agora).
   */
  async update(id: string, input: unknown): Promise<Schedule> {
    const body = asBody(input)
    const before = await this.get(id)
    const patch: SchedulePatch = {}
    if ('scheduledFor' in body) patch.scheduledFor = date(body, 'scheduledFor')
    if ('caption' in body) patch.caption = text(body, 'caption', CAPTION_MAX)
    if ('videoUrl' in body || 'cloudinaryPublicId' in body) {
      patch.videoUrl = videoUrl(body)
      patch.cloudinaryPublicId = text(body, 'cloudinaryPublicId', 500)
    }
    if (Object.keys(patch).length === 0) throw new AppError('Nada para mudar: envie "scheduledFor", "caption" ou o vídeo.', 400, 'BAD_BODY')

    // a legenda e o vídeo ficam gravados no container do Instagram: se mudaram, ele não serve mais
    const contentChanged =
      (patch.caption !== undefined && patch.caption !== before.caption) ||
      (patch.videoUrl !== undefined && patch.videoUrl !== before.videoUrl)
    const updated = await this.store.patch(
      id,
      { ...patch, status: 'pendente', error: null, attempts: 0, ...(contentChanged ? { containerId: null } : {}) },
      this.now(),
      ['pendente', 'falhou'],
    )
    if (!updated) throw new AppError(`Não dá para mudar um agendamento "${before.status}".`, 409, 'NOT_EDITABLE')

    if (patch.cloudinaryPublicId && patch.cloudinaryPublicId !== before.cloudinaryPublicId) await this.discard(before.cloudinaryPublicId)
    return updated
  }

  /** Cancela e apaga o vídeo que estava esperando no Cloudinary. */
  async cancel(id: string): Promise<Schedule> {
    const before = await this.get(id)
    const cancelled = await this.store.patch(id, { status: 'cancelado' }, this.now(), ['pendente', 'falhou'])
    if (!cancelled) throw new AppError(`Não dá para cancelar um agendamento "${before.status}".`, 409, 'NOT_EDITABLE')
    await this.discard(before.cloudinaryPublicId)
    return cancelled
  }

  /** O PC envia o token atual; ele substitui o anterior para todos os agendamentos. */
  async setAccount(input: unknown) {
    const body = asBody(input)
    await this.store.setAccount(text(body, 'accountId', 100), text(body, 'accessToken', 2000), this.now())
    return this.account()
  }

  /** O resumo da conta. O token nunca sai do publicador. */
  async account() {
    const account = await this.store.getAccount()
    return account
      ? { connected: true, accountId: account.accountId, updatedAt: account.updatedAt }
      : { connected: false, accountId: null, updatedAt: null }
  }

  /** Apagar do Cloudinary é limpeza: se falhar, o agendamento não falha junto. */
  private async discard(publicId: string) {
    await this.media.destroy(publicId).catch((error: Error) => this.log(`Não apaguei ${publicId} do Cloudinary: ${error.message}`))
  }
}

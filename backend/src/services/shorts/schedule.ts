/**
 * Agendar no Instagram pelo publicador (ADR 0043, etapa 2).
 *
 * O PC prepara (sobe o MP4 para o Cloudinary e manda o pedido); o publicador, no Render,
 * guarda a fila e publica na hora, mesmo com o PC desligado. Aqui o projeto guarda só uma
 * cópia do agendamento (`project.scheduled`) para o app mostrar; quem manda é o publicador,
 * e `syncSchedules` traz o que mudou lá (publicado, falhou, cancelado).
 */

import { AppError } from '../../middleware/errorHandler.js'
import { logger } from '../../utils/logger.js'
import { PublisherClient, PublisherError, publisherConfig, type RemoteSchedule } from '../publisher/client.js'
import { publisherClient as client, pushAccount, pushAccountQuietly } from '../publisher/account.js'
import { getProject, listProjects, recordOutput } from './projects.js'
import { destroyVideo, markPublished, uploadVideo } from './publish.js'
import { renderedFile } from './render.js'
import type { ScheduledPost, ShortProject } from './types.js'

/** O Instagram corta a legenda em 2.200 caracteres. */
const CAPTION_MAX = 2200
/** Uma hora alguns minutos no passado ainda vale: é o "publicar agora". */
const PAST_TOLERANCE_MS = 5 * 60_000
/** Pasta no Cloudinary dos vídeos que esperam a hora (o publicador apaga depois). */
const FOLDER = 'instasearch-agendados'

function checkCaption(caption: unknown): string {
  const text = String(caption ?? '').trim()
  if (!text) throw new AppError('Escreva a legenda do post', 400, 'VALIDATION_ERROR')
  if (text.length > CAPTION_MAX) throw new AppError(`A legenda passa de ${CAPTION_MAX} caracteres, o limite do Instagram.`, 400, 'VALIDATION_ERROR')
  return text
}

export function checkWhen(value: unknown, now = new Date()): string {
  const when = new Date(String(value ?? ''))
  if (Number.isNaN(when.getTime())) throw new AppError('Escolha a data e a hora do post.', 400, 'VALIDATION_ERROR')
  if (when.getTime() < now.getTime() - PAST_TOLERANCE_MS) throw new AppError('Essa hora já passou.', 400, 'VALIDATION_ERROR')
  return when.toISOString()
}

/** A cópia local de um agendamento do publicador. */
export function toLocal(remote: RemoteSchedule, renderKey: string, now = new Date()): ScheduledPost {
  return {
    id: remote.id,
    scheduledFor: remote.scheduledFor,
    caption: remote.caption,
    // `pendente` com erro = vai tentar de novo; o erro fica para o app mostrar
    status: remote.status === 'publicando' || remote.status === 'falhou' ? remote.status : 'pendente',
    ...(remote.error ? { error: remote.error } : {}),
    renderKey,
    syncedAt: now.toISOString(),
  }
}

/** Agenda o MP4 atual do projeto. */
export async function scheduleInstagram(id: string, input: { caption?: unknown; scheduledFor?: unknown }) {
  const publisher = client()
  const caption = checkCaption(input.caption)
  const scheduledFor = checkWhen(input.scheduledFor)
  const { project, file } = await renderedFile(id)
  if (project.published?.instagram) throw new AppError('Este vídeo já foi publicado no Instagram.', 409, 'ALREADY_PUBLISHED')
  if (project.scheduled) throw new AppError('Este vídeo já está agendado. Mude a hora ou cancele o agendamento.', 409, 'ALREADY_SCHEDULED')

  // o token vai antes do vídeo: se o publicador estiver fora do ar, nada sobe à toa
  await pushAccount(publisher)
  const upload = await uploadVideo(file, FOLDER)
  let remote: RemoteSchedule
  try {
    remote = await publisher.create({ projectId: id, videoUrl: upload.url, cloudinaryPublicId: upload.publicId, caption, scheduledFor })
  } catch (error) {
    // com resposta de erro, o publicador não criou nada: o vídeo pode sair do Cloudinary.
    // Sem resposta, talvez tenha criado: o vídeo fica, e a sincronização adota o agendamento.
    if (!(error instanceof PublisherError) || error.status !== 0) await destroyVideo(upload.publicId)
    throw error
  }
  logger.info(`🗓️ Agendado no Instagram: ${project.title} para ${scheduledFor}`)
  return recordOutput(id, { scheduled: toLocal(remote, project.render!.key), status: 'agendado' })
}

async function scheduledOf(id: string) {
  const project = await getProject(id)
  if (!project.scheduled) throw new AppError('Este vídeo não está agendado.', 404, 'NOT_SCHEDULED')
  return { project, scheduled: project.scheduled }
}

/**
 * Muda a hora e/ou a legenda. Também é como se tenta de novo um que falhou, e como se
 * publica agora (hora = agora): o publicador volta o item para `pendente`.
 */
export async function updateSchedule(id: string, input: { caption?: unknown; scheduledFor?: unknown }) {
  const { scheduled } = await scheduledOf(id)
  const changes: { caption?: string; scheduledFor?: string } = {}
  if (input.caption !== undefined) changes.caption = checkCaption(input.caption)
  if (input.scheduledFor !== undefined) changes.scheduledFor = checkWhen(input.scheduledFor)
  if (!changes.caption && !changes.scheduledFor) throw new AppError('Nada para mudar: envie a hora ou a legenda.', 400, 'VALIDATION_ERROR')
  const remote = await client().update(scheduled.id, changes)
  return recordOutput(id, { scheduled: toLocal(remote, scheduled.renderKey) })
}

/**
 * Troca o vídeo agendado pelo MP4 atual, quando o projeto foi renderizado de novo depois
 * de agendar (ADR 0043, adendo). Só acontece quando o usuário pede.
 */
export async function resendVideo(id: string) {
  const { scheduled } = await scheduledOf(id)
  const { project, file } = await renderedFile(id)
  if (project.render!.key === scheduled.renderKey) throw new AppError('O vídeo agendado já é o MP4 atual.', 409, 'SAME_VIDEO')
  const upload = await uploadVideo(file, FOLDER)
  let remote: RemoteSchedule
  try {
    // o publicador apaga o vídeo antigo do Cloudinary quando recebe o novo
    remote = await client().update(scheduled.id, { videoUrl: upload.url, cloudinaryPublicId: upload.publicId })
  } catch (error) {
    if (!(error instanceof PublisherError) || error.status !== 0) await destroyVideo(upload.publicId)
    throw error
  }
  return recordOutput(id, { scheduled: toLocal(remote, project.render!.key) })
}

/** Cancela no publicador (que apaga o vídeo do Cloudinary) e solta o projeto. */
export async function cancelSchedule(id: string) {
  const { scheduled } = await scheduledOf(id)
  const publisher = client()
  try {
    await publisher.cancel(scheduled.id)
  } catch (error) {
    // 409: já saiu (ou está saindo). 404: o publicador não tem mais. Nos dois, quem decide é a sincronização.
    if (error instanceof PublisherError && (error.status === 409 || error.status === 404)) {
      await syncSchedules(publisher)
      const after = await getProject(id)
      if (after.published?.instagram) throw new AppError('Tarde demais: o vídeo já foi publicado.', 409, 'ALREADY_PUBLISHED')
      if (after.scheduled?.status === 'publicando') throw new AppError('Tarde demais: o vídeo está sendo publicado agora.', 409, 'PUBLISHING')
      if (error.status === 409) throw error
    } else {
      throw error
    }
  }
  return recordOutput(id, { scheduled: undefined, status: 'salvo' })
}

/** O que a sincronização deve fazer com um projeto, dado o que o publicador tem. */
export type Reconcile =
  | { kind: 'none' }
  | { kind: 'update'; scheduled: ScheduledPost }
  | { kind: 'published'; mediaId: string | null; permalink: string | null; at: string }
  | { kind: 'cancelled' }

const ACTIVE = ['pendente', 'publicando', 'falhou']

/**
 * Compara o projeto com a fila do publicador, sem tocar em nada (é o que os testes conferem).
 * Um agendamento do projeto que o PC não conhece (a resposta do "agendar" se perdeu) é adotado.
 */
export function reconcile(project: ShortProject, remote: RemoteSchedule[], now = new Date()): Reconcile {
  const local = project.scheduled
  const found = local
    ? remote.find(r => r.id === local.id)
    : project.published?.instagram
      ? undefined
      : remote.find(r => r.projectId === project.id && ACTIVE.includes(r.status))
  if (!found) {
    if (!local) return { kind: 'none' }
    // o publicador perdeu o item (banco apagado?): o app mostra, sem fingir que está agendado
    if (local.status === 'falhou' && local.error?.startsWith('O publicador não tem')) return { kind: 'none' }
    return { kind: 'update', scheduled: { ...local, status: 'falhou', error: 'O publicador não tem mais este agendamento. Cancele e agende de novo.', syncedAt: now.toISOString() } }
  }
  if (found.status === 'publicado') return { kind: 'published', mediaId: found.mediaId, permalink: found.permalink, at: found.publishedAt ?? now.toISOString() }
  if (found.status === 'cancelado') return local ? { kind: 'cancelled' } : { kind: 'none' }

  const next = toLocal(found, local?.renderKey ?? project.render?.key ?? '', now)
  const same = local && local.scheduledFor === next.scheduledFor && local.caption === next.caption &&
    local.status === next.status && (local.error ?? null) === (next.error ?? null)
  return same ? { kind: 'none' } : { kind: 'update', scheduled: next }
}

/** Traz do publicador o que mudou e grava nos projetos. Devolve quantos mudaram. */
export async function syncSchedules(publisher = client()) {
  const remote = await publisher.list()
  let changed = 0
  for (const project of await listProjects()) {
    const action = reconcile(project, remote)
    if (action.kind === 'none') continue
    changed++
    if (action.kind === 'published') {
      // id vazio quando o publicador não achou o post: as métricas pulam esse (ADR 0021)
      await markPublished(project.id, 'instagram', { id: action.mediaId ?? '', url: action.permalink ?? undefined, at: action.at })
      await recordOutput(project.id, { scheduled: undefined })
      logger.info(`✅ Publicado pelo agendamento: ${project.title}`)
    } else if (action.kind === 'cancelled') {
      await recordOutput(project.id, { scheduled: undefined, status: project.status === 'agendado' ? 'salvo' : project.status })
    } else {
      await recordOutput(project.id, { scheduled: action.scheduled, status: project.published?.instagram ? project.status : 'agendado' })
    }
  }
  return changed
}

/** Para a tela (etapa 3): sincroniza e devolve os agendamentos, com o estado do publicador. */
export async function scheduleOverview() {
  const config = publisherConfig()
  let online = false
  let error: string | null = null
  if (config) {
    try {
      await syncSchedules(new PublisherClient(config))
      online = true
    } catch (e: any) {
      error = e.message
    }
  }
  const items = (await listProjects())
    .filter(p => p.scheduled)
    .map(p => ({
      projectId: p.id,
      title: p.title,
      scheduled: p.scheduled!,
      // o MP4 mudou depois de agendar: o app avisa e oferece reenviar
      videoChanged: !!p.render && p.render.key !== p.scheduled!.renderKey,
    }))
    .sort((a, b) => a.scheduled.scheduledFor.localeCompare(b.scheduled.scheduledFor))
  return { configured: !!config, online, error, items }
}

/** De quanto em quanto tempo o PC confere o publicador enquanto está ligado. */
const SYNC_MS = 5 * 60_000
let timer: NodeJS.Timeout | null = null

/** Ao ligar o backend: envia o token e sincroniza; depois, sincroniza a cada 5 minutos. */
export function startScheduleSync() {
  if (!publisherConfig() || timer) return
  const run = () => syncSchedules().then(
    changed => changed && logger.info(`🗓️ Agendamentos sincronizados: ${changed} mudaram`),
    (error: Error) => logger.warn(`⚠️ Não consegui sincronizar com o publicador: ${error.message}`),
  )
  pushAccountQuietly()
  void run()
  timer = setInterval(run, SYNC_MS)
}

export function stopScheduleSync() {
  if (timer) clearInterval(timer)
  timer = null
}

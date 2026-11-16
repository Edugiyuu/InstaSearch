/** Os estados de um agendamento (ADR 0043). `publicando` existe para nunca postar duas vezes. */
export type ScheduleStatus = 'pendente' | 'publicando' | 'publicado' | 'falhou' | 'cancelado'

export interface Schedule {
  id: string
  /** id do projeto de Short no app do PC; o publicador só guarda e devolve */
  projectId: string
  videoUrl: string
  cloudinaryPublicId: string
  caption: string
  scheduledFor: string
  status: ScheduleStatus
  /** container criado no Instagram; guardado antes de publicar, para conferir depois de uma queda */
  containerId: string | null
  mediaId: string | null
  permalink: string | null
  error: string | null
  attempts: number
  createdAt: string
  updatedAt: string
  publishedAt: string | null
}

export interface NewSchedule {
  projectId: string
  videoUrl: string
  cloudinaryPublicId: string
  caption: string
  scheduledFor: string
}

/** A conta do Instagram que publica: uma só, substituída pelo PC a cada contato. */
export interface Account {
  accountId: string
  accessToken: string
  updatedAt: string
}

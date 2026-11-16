import { randomUUID } from 'node:crypto'
import { seal, unseal } from '../crypto.js'
import type { Account, NewSchedule, Schedule, ScheduleStatus } from '../types.js'

/** O mínimo que o store usa do `pg.Pool`; nos testes, quem responde é o pg-mem. */
export interface Db {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>
}

/** Os campos que mudam depois de criado. As chaves viram colunas pelo mapa abaixo. */
export type SchedulePatch = Partial<Pick<Schedule,
  'videoUrl' | 'cloudinaryPublicId' | 'caption' | 'scheduledFor' | 'status' | 'containerId' |
  'mediaId' | 'permalink' | 'error' | 'attempts' | 'publishedAt'>>

const COLUMNS: Record<keyof SchedulePatch, string> = {
  videoUrl: 'video_url',
  cloudinaryPublicId: 'cloudinary_public_id',
  caption: 'caption',
  scheduledFor: 'scheduled_for',
  status: 'status',
  containerId: 'container_id',
  mediaId: 'media_id',
  permalink: 'permalink',
  error: 'error',
  attempts: 'attempts',
  publishedAt: 'published_at',
}

const iso = (value: Date | string | null) => (value === null ? null : new Date(value).toISOString())

function toSchedule(row: any): Schedule {
  return {
    id: row.id,
    projectId: row.project_id,
    videoUrl: row.video_url,
    cloudinaryPublicId: row.cloudinary_public_id,
    caption: row.caption,
    scheduledFor: iso(row.scheduled_for)!,
    status: row.status,
    containerId: row.container_id,
    mediaId: row.media_id,
    permalink: row.permalink,
    error: row.error,
    attempts: row.attempts,
    createdAt: iso(row.created_at)!,
    updatedAt: iso(row.updated_at)!,
    publishedAt: iso(row.published_at),
  }
}

/**
 * A fila de agendamentos e a conta, no Postgres.
 *
 * A hora "agora" vem sempre de quem chama, e não do `now()` do banco: assim o teste
 * controla o relógio e o banco não precisa estar com a hora certa.
 */
export class Store {
  constructor(private db: Db, private secret: string) {}

  /** Cria as tabelas se ainda não existem. Roda a cada início do serviço. */
  async migrate() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS schedules (
        id text PRIMARY KEY,
        project_id text NOT NULL,
        video_url text NOT NULL,
        cloudinary_public_id text NOT NULL,
        caption text NOT NULL,
        scheduled_for timestamptz NOT NULL,
        status text NOT NULL,
        container_id text,
        media_id text,
        permalink text,
        error text,
        attempts integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        published_at timestamptz
      )`)
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS account (
        id integer PRIMARY KEY,
        account_id text NOT NULL,
        access_token text NOT NULL,
        updated_at timestamptz NOT NULL
      )`)
  }

  async insert(input: NewSchedule, now: Date): Promise<Schedule> {
    const { rows } = await this.db.query(
      `INSERT INTO schedules (id, project_id, video_url, cloudinary_public_id, caption, scheduled_for, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'pendente', $7, $7) RETURNING *`,
      [randomUUID(), input.projectId, input.videoUrl, input.cloudinaryPublicId, input.caption, input.scheduledFor, now.toISOString()],
    )
    return toSchedule(rows[0])
  }

  async get(id: string): Promise<Schedule | null> {
    const { rows } = await this.db.query('SELECT * FROM schedules WHERE id = $1', [id])
    return rows[0] ? toSchedule(rows[0]) : null
  }

  /** Os mais recentes primeiro (pela hora marcada). */
  async list(limit = 200): Promise<Schedule[]> {
    const { rows } = await this.db.query('SELECT * FROM schedules ORDER BY scheduled_for DESC LIMIT $1', [limit])
    return rows.map(toSchedule)
  }

  /** O agendamento ainda vivo (pendente ou publicando) de um projeto, se houver. */
  async activeForProject(projectId: string): Promise<Schedule | null> {
    const { rows } = await this.db.query(
      `SELECT * FROM schedules WHERE project_id = $1 AND status IN ('pendente', 'publicando') LIMIT 1`,
      [projectId],
    )
    return rows[0] ? toSchedule(rows[0]) : null
  }

  /** Pendentes com a hora já vencida, do mais antigo para o mais novo. */
  async due(now: Date): Promise<Schedule[]> {
    const { rows } = await this.db.query(
      `SELECT * FROM schedules WHERE status = 'pendente' AND scheduled_for <= $1 ORDER BY scheduled_for`,
      [now.toISOString()],
    )
    return rows.map(toSchedule)
  }

  /** Itens parados em `publicando` desde antes de `before`: o serviço caiu no meio. */
  async stale(before: Date): Promise<Schedule[]> {
    const { rows } = await this.db.query(
      `SELECT * FROM schedules WHERE status = 'publicando' AND updated_at < $1 ORDER BY scheduled_for`,
      [before.toISOString()],
    )
    return rows.map(toSchedule)
  }

  /**
   * Pega um pendente para publicar. O `WHERE status = 'pendente'` faz a troca valer para um
   * só: se dois processos tentarem, o banco atualiza a linha para o primeiro e devolve
   * nada para o segundo.
   */
  async claim(id: string, now: Date): Promise<Schedule | null> {
    const { rows } = await this.db.query(
      `UPDATE schedules SET status = 'publicando', attempts = attempts + 1, updated_at = $2
       WHERE id = $1 AND status = 'pendente' RETURNING *`,
      [id, now.toISOString()],
    )
    return rows[0] ? toSchedule(rows[0]) : null
  }

  /** Retoma um item parado em `publicando`, com a mesma garantia de "um só" do `claim`. */
  async reclaim(id: string, before: Date, now: Date): Promise<Schedule | null> {
    const { rows } = await this.db.query(
      `UPDATE schedules SET updated_at = $3
       WHERE id = $1 AND status = 'publicando' AND updated_at < $2 RETURNING *`,
      [id, before.toISOString(), now.toISOString()],
    )
    return rows[0] ? toSchedule(rows[0]) : null
  }

  /**
   * Muda os campos de um agendamento. Com `onlyIf`, só muda se o estado atual for um dos
   * listados, e devolve `null` se não for (ou se o id não existe).
   */
  async patch(id: string, patch: SchedulePatch, now: Date, onlyIf?: ScheduleStatus[]): Promise<Schedule | null> {
    const keys = Object.keys(patch) as (keyof SchedulePatch)[]
    const sets = keys.map((key, i) => `${COLUMNS[key]} = $${i + 3}`)
    const params: unknown[] = [id, now.toISOString(), ...keys.map(key => patch[key])]
    let where = 'id = $1'
    if (onlyIf) {
      const marks = onlyIf.map((_, i) => `$${params.length + i + 1}`)
      where += ` AND status IN (${marks.join(', ')})`
      params.push(...onlyIf)
    }
    const { rows } = await this.db.query(
      `UPDATE schedules SET ${['updated_at = $2', ...sets].join(', ')} WHERE ${where} RETURNING *`,
      params,
    )
    return rows[0] ? toSchedule(rows[0]) : null
  }

  /** Guarda a conta (uma linha só, de id 1), com o token cifrado. */
  async setAccount(accountId: string, accessToken: string, now: Date) {
    await this.db.query(
      `INSERT INTO account (id, account_id, access_token, updated_at) VALUES (1, $1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET account_id = $1, access_token = $2, updated_at = $3`,
      [accountId, seal(accessToken, this.secret), now.toISOString()],
    )
  }

  /** `null` se o PC ainda não enviou o token, ou se o PUBLISHER_SECRET mudou depois. */
  async getAccount(): Promise<Account | null> {
    const { rows } = await this.db.query('SELECT * FROM account WHERE id = 1')
    if (!rows[0]) return null
    const accessToken = unseal(rows[0].access_token, this.secret)
    if (!accessToken) return null
    return { accountId: rows[0].account_id, accessToken, updatedAt: iso(rows[0].updated_at)! }
  }
}

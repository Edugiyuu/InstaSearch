import { describe, expect, it } from '@jest/globals'
import type { RemoteSchedule } from '../publisher/client.js'
import { checkWhen, reconcile, toLocal } from './schedule.js'
import type { ScheduledPost, ShortProject } from './types.js'

const NOW = new Date('2026-11-16T12:00:00.000Z')

function remote(changes: Partial<RemoteSchedule> = {}): RemoteSchedule {
  return {
    id: 'agendamento-1',
    projectId: 'projeto-1',
    videoUrl: 'https://res.cloudinary.com/demo/video/upload/v.mp4',
    cloudinaryPublicId: 'instasearch-agendados/v',
    caption: 'Legenda',
    scheduledFor: '2026-11-17T18:00:00.000Z',
    status: 'pendente',
    mediaId: null,
    permalink: null,
    error: null,
    attempts: 0,
    publishedAt: null,
    ...changes,
  }
}

const local = (changes: Partial<ScheduledPost> = {}): ScheduledPost => ({
  ...toLocal(remote(), 'render-a', NOW),
  ...changes,
})

/** Só os campos que a sincronização lê; o resto do projeto não importa aqui. */
function project(changes: Partial<ShortProject> = {}): ShortProject {
  return { id: 'projeto-1', title: 'Vídeo', status: 'agendado', render: { file: 'v.mp4', key: 'render-a', at: '' }, ...changes } as ShortProject
}

describe('checkWhen', () => {
  it('aceita uma hora futura e devolve em ISO', () => {
    expect(checkWhen('2026-11-17T15:00:00-03:00', NOW)).toBe('2026-11-17T18:00:00.000Z')
  })

  it('aceita "agora" com alguns minutos de atraso (publicar agora)', () => {
    expect(() => checkWhen('2026-11-16T11:57:00.000Z', NOW)).not.toThrow()
  })

  it('recusa hora que já passou e data inválida', () => {
    expect(() => checkWhen('2026-11-16T11:00:00.000Z', NOW)).toThrow('Essa hora já passou')
    expect(() => checkWhen('amanhã', NOW)).toThrow('data e a hora')
    expect(() => checkWhen(undefined, NOW)).toThrow('data e a hora')
  })
})

describe('reconcile', () => {
  it('nada a fazer quando o publicador tem o mesmo que o PC', () => {
    expect(reconcile(project({ scheduled: local() }), [remote()], NOW)).toEqual({ kind: 'none' })
  })

  it('projeto sem agendamento e sem nada no publicador: nada a fazer', () => {
    expect(reconcile(project({ scheduled: undefined, status: 'salvo' }), [], NOW)).toEqual({ kind: 'none' })
  })

  it('publicado no publicador: o projeto vira publicado, com o link e a hora de lá', () => {
    const published = remote({ status: 'publicado', mediaId: 'm1', permalink: 'https://instagram.com/reel/m1/', publishedAt: '2026-11-17T18:01:00.000Z' })
    expect(reconcile(project({ scheduled: local() }), [published], NOW)).toEqual({
      kind: 'published', mediaId: 'm1', permalink: 'https://instagram.com/reel/m1/', at: '2026-11-17T18:01:00.000Z',
    })
  })

  it('falhou no publicador: o projeto mostra o motivo e guarda o vídeo que foi enviado', () => {
    const action = reconcile(project({ scheduled: local(), render: { file: 'v2.mp4', key: 'render-b', at: '' } }), [remote({ status: 'falhou', error: 'Instagram: token expirado' })], NOW)
    expect(action).toMatchObject({ kind: 'update', scheduled: { status: 'falhou', error: 'Instagram: token expirado', renderKey: 'render-a' } })
  })

  it('vai tentar de novo: continua pendente, com o erro para mostrar', () => {
    const action = reconcile(project({ scheduled: local() }), [remote({ error: 'Sem resposta do Instagram', attempts: 1 })], NOW)
    expect(action).toMatchObject({ kind: 'update', scheduled: { status: 'pendente', error: 'Sem resposta do Instagram' } })
  })

  it('a hora mudou no publicador: o PC atualiza a cópia', () => {
    const action = reconcile(project({ scheduled: local() }), [remote({ scheduledFor: '2026-11-18T10:00:00.000Z' })], NOW)
    expect(action).toMatchObject({ kind: 'update', scheduled: { scheduledFor: '2026-11-18T10:00:00.000Z' } })
  })

  it('cancelado no publicador: o projeto solta o agendamento', () => {
    expect(reconcile(project({ scheduled: local() }), [remote({ status: 'cancelado' })], NOW)).toEqual({ kind: 'cancelled' })
  })

  it('o publicador perdeu o agendamento: falha visível, uma vez só', () => {
    const action = reconcile(project({ scheduled: local() }), [], NOW)
    expect(action).toMatchObject({ kind: 'update', scheduled: { status: 'falhou' } })
    if (action.kind !== 'update') throw new Error('era para ser update')
    expect(reconcile(project({ scheduled: action.scheduled }), [], NOW)).toEqual({ kind: 'none' })
  })

  it('a resposta do "agendar" se perdeu: o PC adota o agendamento do projeto', () => {
    const action = reconcile(project({ scheduled: undefined, status: 'salvo' }), [remote()], NOW)
    expect(action).toMatchObject({ kind: 'update', scheduled: { id: 'agendamento-1', status: 'pendente', renderKey: 'render-a' } })
  })

  it('não adota agendamento de outro projeto, cancelado ou de vídeo já publicado', () => {
    expect(reconcile(project({ scheduled: undefined }), [remote({ projectId: 'outro' })], NOW)).toEqual({ kind: 'none' })
    expect(reconcile(project({ scheduled: undefined }), [remote({ status: 'cancelado' })], NOW)).toEqual({ kind: 'none' })
    const published = project({ scheduled: undefined, published: { instagram: { id: 'm1', at: '' } } })
    expect(reconcile(published, [remote()], NOW)).toEqual({ kind: 'none' })
  })
})

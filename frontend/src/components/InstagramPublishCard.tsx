import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { errorMessage, ScheduleOverview, scheduledVideoChanged, ShortProject, shortsApi } from '../api/shorts'
import { Segmented, Spinner } from './flow'

type Mode = 'agora' | 'agendar'
const MODE_LABEL: Record<Mode, string> = { agora: 'Agora', agendar: 'Agendar' }

/** "2026-11-27T18:00" para o <input type="datetime-local">, no fuso do navegador. */
function toInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** A sugestão de hora: a próxima hora cheia, daqui a pelo menos 30 minutos. */
function nextSlot() {
  const d = new Date(Date.now() + 30 * 60_000)
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 1)
  return toInput(d)
}

const WHEN = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
export const formatWhen = (iso: string) => WHEN.format(new Date(iso))

interface Props {
  project: ShortProject
  caption: string
  /** o MP4 está pronto */
  ready: boolean
  username?: string
  onSaved: (p: ShortProject) => void
  onMessage: (text: string | null) => void
}

/**
 * O destino Instagram do modal Publicar: publicar agora ou agendar pelo publicador
 * (ADR 0043). Com um agendamento, mostra o estado real dele e as ações que cabem.
 */
function InstagramPublishCard({ project, caption, ready, username, onSaved, onMessage }: Props) {
  const [mode, setMode] = useState<Mode>('agora')
  const [when, setWhen] = useState(() => (project.scheduled ? toInput(new Date(project.scheduled.scheduledFor)) : nextSlot()))
  const [busy, setBusy] = useState<string | null>(null)
  // o estado do publicador; pedir a lista também sincroniza este projeto
  const [publisher, setPublisher] = useState<ScheduleOverview | null>(null)

  useEffect(() => {
    let alive = true
    shortsApi.listSchedules().then(
      async overview => {
        if (!alive) return
        setPublisher(overview)
        if (overview.online) onSaved(await shortsApi.getProject(project.id))
      },
      () => alive && setPublisher({ configured: false, online: false, error: null, items: [] }),
    )
    return () => {
      alive = false
    }
    // só ao abrir o modal
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // perto da hora (ou publicando), confere de 5 em 5 s: o card vira "publicado" sozinho
  const s = project.scheduled
  const due = !!s && (s.status === 'publicando' || (s.status === 'pendente' && Date.parse(s.scheduledFor) - Date.now() < 2 * 60_000))
  useEffect(() => {
    if (!due) return
    const timer = setInterval(async () => {
      try {
        const overview = await shortsApi.listSchedules()
        setPublisher(overview)
        if (overview.online) onSaved(await shortsApi.getProject(project.id))
      } catch {
        // tenta de novo na próxima volta
      }
    }, 5000)
    return () => clearInterval(timer)
  }, [due, project.id, onSaved])

  // a hora mostrada no campo acompanha a do agendamento quando ela muda
  useEffect(() => {
    if (s?.scheduledFor) setWhen(toInput(new Date(s.scheduledFor)))
  }, [s?.scheduledFor])

  const run = async (label: string, action: () => Promise<ShortProject>, done: string) => {
    setBusy(label)
    onMessage(null)
    try {
      onSaved(await action())
      onMessage(done)
    } catch (e) {
      onMessage(`Instagram: ${errorMessage(e)}`)
    } finally {
      setBusy(null)
    }
  }

  const whenIso = () => new Date(when).toISOString()
  const ig = project.published?.instagram
  const scheduled = project.scheduled
  const noCaption = !caption.trim()

  const publishNow = () => run('agora', () => shortsApi.publishInstagram(project.id, caption), 'Publicado no Instagram.')
  const schedule = () =>
    run('agendar', () => shortsApi.scheduleInstagram(project.id, { caption, scheduledFor: whenIso() }), `Agendado para ${formatWhen(whenIso())}.`)

  return (
    <section className="pub-card">
      <header>
        <strong>Instagram</strong>
        <span className="pub-who">{username ? `@${username}` : 'não conectado'}</span>
      </header>

      {!username ? (
        <p className="pub-hint">Conecte a conta em <Link to="/configuracoes">Configurações</Link>.</p>
      ) : scheduled ? (
        <ScheduledBox
          project={project}
          caption={caption}
          when={when}
          setWhen={setWhen}
          busy={busy}
          offline={!!publisher && publisher.configured && !publisher.online ? publisher.error ?? 'O publicador não respondeu.' : null}
          onUpdate={changes => run('mudar', () => shortsApi.updateSchedule(project.id, changes), 'Agendamento atualizado.')}
          onResend={() => run('reenviar', () => shortsApi.resendScheduledVideo(project.id), 'O vídeo novo foi enviado ao agendamento.')}
          onCancel={() => run('cancelar', () => shortsApi.cancelSchedule(project.id), 'Agendamento cancelado.')}
        />
      ) : (
        <>
          {!ig && <Segmented value={mode} options={MODE_LABEL} onChange={setMode} disabled={!!busy} />}
          {mode === 'agendar' && !ig ? (
            !publisher ? (
              <p className="pub-hint"><Spinner /> Conferindo o publicador…</p>
            ) : !publisher.configured ? (
              <p className="pub-hint">
                Para agendar, ponha <code>PUBLISHER_URL</code> e <code>PUBLISHER_SECRET</code> no <code>backend/.env</code> (passo a passo em docs/INSTALACAO.md).
              </p>
            ) : (
              <>
                <input className="field" type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} aria-label="Data e hora do post" />
                <p className="pub-hint">
                  Publica na hora marcada, mesmo com o PC desligado.
                  {!publisher.online && <span className="c-danger"> O publicador não respondeu agora: {publisher.error}</span>}
                </p>
              </>
            )
          ) : (
            <p className="pub-hint">Reels com a legenda acima.</p>
          )}
          {ig && <p className="pub-done">✓ Publicado {ig.url ? <a href={ig.url} target="_blank" rel="noreferrer">ver post ↗</a> : ''}</p>}
          {mode === 'agendar' && !ig ? (
            <button className="btn-y" disabled={!ready || noCaption || !!busy || !publisher?.configured || !when} onClick={schedule}>
              {busy === 'agendar' ? <><Spinner /> Agendando…</> : 'Agendar no Instagram'}
            </button>
          ) : (
            <button className="btn-y" disabled={!ready || noCaption || !!busy} onClick={publishNow}>
              {busy === 'agora' ? <><Spinner /> Publicando…</> : ig ? 'Publicar de novo' : 'Publicar no Instagram'}
            </button>
          )}
        </>
      )}
    </section>
  )
}

interface BoxProps {
  project: ShortProject
  caption: string
  when: string
  setWhen: (v: string) => void
  busy: string | null
  offline: string | null
  onUpdate: (changes: { scheduledFor?: string; caption?: string }) => void
  onResend: () => void
  onCancel: () => void
}

/** Um agendamento existente: o estado que o publicador informou e o que dá para fazer. */
function ScheduledBox({ project, caption, when, setWhen, busy, offline, onUpdate, onResend, onCancel }: BoxProps) {
  const s = project.scheduled!
  const publishing = s.status === 'publicando'
  const whenIso = when ? new Date(when).toISOString() : ''
  const captionChanged = !!caption.trim() && caption.trim() !== s.caption.trim()

  return (
    <div className={`pub-sched ${s.status}`}>
      {s.status === 'pendente' && (Date.parse(s.scheduledFor) <= Date.now() ? (
        <p className="pub-sched-head"><Spinner /> Na hora: o publicador pega em instantes…</p>
      ) : (
        <p className="pub-sched-head">🗓️ Agendado para <strong>{formatWhen(s.scheduledFor)}</strong></p>
      ))}
      {publishing && <p className="pub-sched-head"><Spinner /> Publicando agora…</p>}
      {s.status === 'falhou' && <p className="pub-sched-head c-danger">✕ Não publicou</p>}
      {s.error && (
        <p className="pub-hint">{s.status === 'pendente' ? `Vai tentar de novo sozinho. Último erro: ${s.error}` : s.error}</p>
      )}
      {offline && <p className="pub-hint c-danger">O publicador não respondeu agora ({offline}). O estado acima é o da última conferência.</p>}

      {scheduledVideoChanged(project) && !publishing && (
        <div className="pub-sched-warn">
          <span>O vídeo mudou depois de agendar: o agendado é a versão antiga.</span>
          <button className="act" disabled={!!busy} onClick={onResend}>
            {busy === 'reenviar' ? 'Enviando…' : 'Enviar o vídeo novo'}
          </button>
        </div>
      )}
      {captionChanged && !publishing && (
        <div className="pub-sched-warn">
          <span>A legenda acima é diferente da agendada.</span>
          <button className="act" disabled={!!busy} onClick={() => onUpdate({ caption })}>
            {busy === 'mudar' ? 'Salvando…' : 'Usar a legenda acima'}
          </button>
        </div>
      )}

      {!publishing && (
        <>
          <div className="pub-sched-row">
            <input className="field" type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} aria-label="Nova data e hora" />
            <button className="btn-o" disabled={!!busy || !when || (s.status === 'pendente' && whenIso === s.scheduledFor)} onClick={() => onUpdate({ scheduledFor: whenIso })}>
              {s.status === 'falhou' ? 'Tentar de novo' : 'Mudar a hora'}
            </button>
          </div>
          <div className="pub-sched-row">
            <button className="btn-y" disabled={!!busy} onClick={() => onUpdate({ scheduledFor: new Date().toISOString() })}>
              {busy === 'mudar' ? <><Spinner /> Salvando…</> : 'Publicar agora'}
            </button>
            <button className="act c-danger" disabled={!!busy} onClick={onCancel}>
              {busy === 'cancelar' ? 'Cancelando…' : 'Cancelar agendamento'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export default InstagramPublishCard

import fs from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'
import { FileStorage } from '../storage/FileStorage.js'
import { AppError } from '../../middleware/errorHandler.js'
import { generateId } from '../../utils/idGenerator.js'
import { logger } from '../../utils/logger.js'
import { getStyle } from './styles.js'
import { CHANNEL_CATCHPHRASE_ID, cleanTrim, defaultCatchphrases, listCatchphrases } from './catchphrases.js'
import { getPivotConfig, markPivot, pickPhrase, pickPivotClip, pivotHistory, pivotPool } from './pivot.js'
import { forgetProject, importImageFromUrl, pickSfx, refreshSfx, syncUsage } from './library.js'
import { getAppSettings } from './appSettings.js'
import { fetchThumb, pickCandidates, searchWebImages, type WebImage } from './imageSearch.js'
import { adjustBeats, generateScript, pickWebImagesWithAI, type Script } from './shortsAI.js'
import { listSounds, syncSoundUsage } from './sounds.js'
import { normalize } from './library.js'
import { transcribeAudio, WHISPER_MODEL } from './transcription.js'
import { BUILT_IN_TONES, getTone, toneByName } from './tones.js'
import { tierBoard } from './formats.js'
import { applyChoice, clearChoices, validChoice, type ChoiceScope } from './effects.js'
import { CAPTION_ANIMS, CAPTION_MODES, type ChosenEffects, type ChosenField, type AiCredit, type AssemblyLogEntry, type Beat, type FramingChoice, type ProjectSettings, type PivotScene, type ShortProject, type TierEntry, type TierRank, type Transcript, type VideoFormat } from './types.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const AUDIO_DIR = path.join(__dirname, '../../../data/short_projects/audio')
export const RENDERS_DIR = path.join(__dirname, '../../../data/short_projects/renders')

const storage = new FileStorage<ShortProject>('short_projects')
const MAX_UNDO = 15

/**
 * Projetos de antes dos bordões (ADR 0016) guardavam `outro: true/false`, o final do "Seu canal".
 * Na leitura, true vira o bordão migrado e false vira "sem final"; o arquivo muda no próximo save.
 * Projetos de antes do ADR 0040 guardavam legenda 'quadrinho' ou 'limpa', que não existem mais:
 * viram a completa (o 'sem' continua desligado). Uma animação que saiu volta a ser a padrão.
 */
function migrateSettings(project: ShortProject) {
  const outro = project.settings.outro as unknown
  if (typeof outro === 'boolean') project.settings.outro = outro ? CHANNEL_CATCHPHRASE_ID : null
  const { caption, captionAnim } = project.settings
  if (!CAPTION_MODES.includes(caption)) project.settings.caption = 'completa'
  if (captionAnim && !CAPTION_ANIMS.includes(captionAnim)) project.settings.captionAnim = undefined
  return project
}

export async function listProjects() {
  const all = await storage.findAll()
  return all.map(migrateSettings).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function getProject(id: string) {
  const project = await storage.findById(id)
  if (!project) throw new AppError('Projeto não encontrado', 404, 'NOT_FOUND')
  return migrateSettings(project)
}

async function save(project: ShortProject) {
  project.updatedAt = new Date().toISOString()
  const sounds = new Set([project.musicId, ...project.beats.map(b => b.sfxId)].filter(Boolean) as string[])
  await syncSoundUsage(project.id, sounds)
  return storage.save(project)
}

const MOOD_WORDS: Record<string, string[]> = {
  tensa: ['tensa', 'tenso', 'suspense', 'sombria', 'dark', 'phonk', 'epica'],
  animada: ['animada', 'alegre', 'energica', 'divertida', 'engracada', 'pop'],
  calma: ['calma', 'lofi', 'relax', 'suave', 'triste', 'piano'],
}

/** Música de fundo que combina com o clima do estilo (a menos usada entre as que combinam). */
async function pickMusic(mood: string) {
  if (mood === 'sem') return undefined
  const music = await listSounds('musica')
  if (music.length === 0) return undefined
  const words = MOOD_WORDS[mood] ?? []
  const fits = music.filter(m => words.some(w => normalize(`${m.name} ${m.tags.join(' ')}`).includes(w)))
  const pool = fits.length ? fits : music
  return pool.reduce((a, b) => (b.usedIn.length < a.usedIn.length ? b : a)).id
}

type ProjectInput = {
  theme: string
  styleId: string
  duration: number
  /** Tom da biblioteca (ADR 0019). */
  toneId?: string
  /** Antes dos tons na biblioteca: o nome ("Polêmico"). */
  tone?: string
  narration?: string
}

/** O estilo, o tom e a duração do projeto, como o gerador de roteiro precisa (também para a revisão, ADR 0034). */
export async function scriptInputs(input: ProjectInput) {
  const theme = input.theme?.trim()
  if (!theme && !input.narration?.trim()) throw new AppError('Escreva um tema', 400, 'VALIDATION')
  const duration = Math.min(40, Math.max(15, Number(input.duration) || 30))
  const style = await getStyle(input.styleId)
  const tone =
    (input.toneId ? await getTone(input.toneId) : null) ??
    (input.tone ? await toneByName(input.tone) : null) ??
    BUILT_IN_TONES.find(t => t.id === 'curioso')!
  return { theme, duration, style, tone, pivotPhrase: await nextPivotPhrase() }
}

/** A frase da virada do próximo vídeo (ADR 0039): a que está há mais tempo sem sair; nenhuma, com a virada desligada. */
async function nextPivotPhrase() {
  const config = await getPivotConfig()
  if (!config.enabled) return undefined
  return pickPhrase(config.phrases, pivotHistory(await listProjects()))
}

/**
 * `script`: um roteiro já escrito e revisado pelas IAs (ADR 0034); sem ele, o gerador escreve agora.
 * `format` e `tier`: o formato do vídeo e, na tier list, a série e o personagem (ADR 0036); a fileira
 * vem do roteiro. `rival` e `source`: a rival do tema e, na curiosidade, a fonte (ADR 0042).
 */
export async function createProject(input: ProjectInput & { script?: Script; format?: VideoFormat; tier?: Omit<TierEntry, 'rank'>; rival?: string; source?: string }) {
  const { theme, duration, style, tone, pivotPhrase } = await scriptInputs(input)

  const script =
    input.script ??
    (await generateScript({
      theme: theme || 'narração do usuário',
      toneGuide: tone.guide,
      duration,
      style,
      narration: input.narration?.trim() || undefined,
      pivotPhrase,
    }))

  const now = new Date().toISOString()
  const project: ShortProject = {
    id: generateId('short'),
    title: script.title,
    theme: theme || script.title,
    subject: script.subject,
    ...(input.format && input.format !== 'opiniao' ? { format: input.format } : {}),
    ...(input.format === 'tierlist' && input.tier ? { tier: { ...input.tier, rank: script.tierRank ?? 'B' } } : {}),
    ...(input.rival ? { rival: input.rival } : {}),
    ...(input.format === 'curiosidade' && input.source ? { source: input.source } : {}),
    styleId: style.id,
    duration,
    tone: tone.name,
    toneId: tone.id,
    toneGuide: tone.guide,
    narration: script.narration,
    beats: script.beats,
    // a legenda não vem do estilo: nasce completa, média e "pop", e se ajusta na Revisão (ADR 0040)
    settings: { pace: style.pace, effects: style.effects, caption: 'completa', ...(await defaultCatchphrases()) },
    status: 'roteiro',
    history: [],
    ai: { script: script.ai },
    undo: [],
    createdAt: now,
    updatedAt: now,
  }
  return storage.save(project)
}

/** Criação autônoma (ADR 0026): grava em que etapa o projeto está. */
export async function setAutopilot(id: string, autopilot: ShortProject['autopilot']) {
  const project = await getProject(id)
  project.autopilot = autopilot
  return save(project)
}

/** Edição direta (roteiro, ajustes rápidos, título, legenda do post). */
export async function updateProject(id: string, changes: Partial<ShortProject>) {
  const project = await getProject(id)
  const next: ShortProject = { ...project }
  if (typeof changes.title === 'string') next.title = changes.title
  if (typeof changes.postCaption === 'string') next.postCaption = changes.postCaption
  if (typeof changes.audioDuration === 'number') next.audioDuration = changes.audioDuration
  if (changes.musicId !== undefined) next.musicId = changes.musicId
  if (changes.status) next.status = changes.status
  // o item "Curiosidade e fonte" do checklist (ADR 0042): só existe no vídeo que tem a fonte
  if (typeof changes.sourceChecked === 'boolean' && project.source) next.sourceChecked = changes.sourceChecked
  if (changes.settings) {
    next.settings = { ...project.settings, ...changes.settings }
    const volume = next.settings.sfxVolume
    if (volume !== undefined) next.settings.sfxVolume = typeof volume === 'number' && Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : undefined
  }
  if (Array.isArray(changes.beats)) {
    next.undo = [project.beats, ...project.undo].slice(0, MAX_UNDO)
    // texto editado no Roteiro: a cena que não fala mais a frase deixa de ser a virada (ADR 0039)
    next.beats = changes.beats.map(b => (b.pivot ? markPivot([b], b.pivot.phrase)[0] : b))
    next.narration = changes.beats.map(b => b.say).join(' ')
    await syncUsage(id, next.beats)
  }
  return save(next)
}

/** Guarda o MP4 renderizado e as publicações (o updateProject só aceita edições do usuário). */
export async function recordOutput(id: string, changes: Pick<Partial<ShortProject>, 'render' | 'published' | 'status' | 'scheduled'>) {
  const project = await getProject(id)
  return save({ ...project, ...changes })
}

/**
 * De que é o vídeo, para as IAs que escolhem imagens e para o chat (ADR 0024). Projeto antigo, sem o campo:
 * o tema, que costuma citar a obra. Vazio quando o roteiro disse que o vídeo não é sobre nada específico.
 */
export const subjectOf = (p: ShortProject) => p.subject ?? p.theme

/**
 * 04b: a montagem. As imagens vêm só da web (ADR 0022, 1B): as que a montagem pôs antes saem e são
 * buscadas de novo ("Escolher de novo"); as que o usuário escolheu ficam. Depois, sons e
 * música, e o projeto passa para a revisão. `images: false`: só limpa, e a busca fica para depois
 * (a criação sozinha mostra a busca como uma etapa própria, ADR 0026).
 */
export async function assemble(id: string, opts: { images?: boolean } = {}) {
  const project = await getProject(id)
  project.beats = project.beats.map(b => (b.locked || b.tier ? b : { ...b, imageId: undefined, imageStatus: 'missing' as const }))
  const log: AssemblyLogEntry[] = []
  // a virada antes das imagens: a cena com clipe não precisa de imagem (ADR 0039)
  const pivot = await assignPivot(project)
  if (pivot) log.push(pivot)
  if (opts.images !== false) {
    const fill = await fillFromWeb(project)
    if (fill.ai) log.push({ beatId: 'ia', status: 'match', message: '✨ A IA olhou as sugestões da web e escolheu as imagens', ai: fill.ai })
    for (const r of fill.results) log.push({ beatId: r.beatId, status: r.ok ? 'match' : 'missing', message: r.message })
  }
  project.beats = await refreshSfx(id, project.beats)
  if (project.musicId === undefined) {
    const style = await getStyle(project.styleId)
    const musicId = await pickMusic(style.music)
    if (musicId) project.musicId = musicId
  }
  if (project.status === 'roteiro') project.status = 'revisao'
  return { project: await save(project), log }
}

/**
 * O clipe da cena da virada (ADR 0039), pelo rodízio da aba Bordões. O clipe que o usuário escolheu fica; o
 * que a montagem pôs também (montar de novo não troca a dança), a menos que ele tenha saído do rodízio.
 */
async function assignPivot(project: ShortProject): Promise<AssemblyLogEntry | undefined> {
  const beat = project.beats.find(b => b.pivot)
  if (!beat?.pivot || beat.pivot.locked) return undefined
  const clips = await listCatchphrases()
  const pool = pivotPool(clips)
  if (typeof beat.pivot.clipId === 'string' && pool.some(c => c.id === beat.pivot!.clipId)) return undefined
  const clipId = pickPivotClip(clips, pivotHistory(await listProjects(), project.id), await getPivotConfig())
  beat.pivot = { ...beat.pivot, clipId }
  if (!clipId) return { beatId: beat.id, status: 'missing', message: `Virada “${beat.pivot.phrase}”: nenhum clipe no meio (Biblioteca → Bordões); a cena fica com imagem` }
  return { beatId: beat.id, status: 'match', message: `Virada “${beat.pivot.phrase}” → ${clips.find(c => c.id === clipId)?.name ?? 'clipe'}` }
}

/**
 * Revisão: a cena da virada. clipId: outro clipe, ou null = "Sem virada aqui" (a cena volta a pedir imagem);
 * trim e volume: neste vídeo, por cima dos do clipe (null volta ao do clipe).
 */
export async function setBeatPivot(id: string, beatId: string, changes: { clipId?: unknown; trim?: unknown; volume?: unknown }) {
  const project = await getProject(id)
  const beat = project.beats.find(b => b.id === beatId)
  if (!beat?.pivot) throw new AppError('Esta cena não é a virada', 404, 'NOT_FOUND')
  const pivot: PivotScene = { ...beat.pivot }
  const clips = await listCatchphrases()
  if (changes.clipId === null) Object.assign(pivot, { clipId: null, locked: true, trim: undefined, volume: undefined })
  else if (typeof changes.clipId === 'string') {
    if (!pivotPool(clips).some(c => c.id === changes.clipId)) throw new AppError('Esse clipe não está no meio', 400, 'VALIDATION')
    // outro clipe: o trecho deste vídeo era do anterior
    Object.assign(pivot, { clipId: changes.clipId, locked: true, ...(changes.clipId !== beat.pivot.clipId ? { trim: undefined } : {}) })
  }
  const clip = clips.find(c => c.id === pivot.clipId)
  if (changes.trim === null) pivot.trim = undefined
  else if (changes.trim !== undefined && clip) pivot.trim = cleanTrim(changes.trim, clip.duration) ?? pivot.trim
  if (changes.volume === null) pivot.volume = undefined
  else if (typeof changes.volume === 'number' && Number.isFinite(changes.volume)) pivot.volume = Math.round(Math.min(1, Math.max(0, changes.volume)) * 100) / 100
  beat.pivot = pivot
  return save(project)
}

/** "Peça um ajuste": a IA muda as batidas e a montagem busca na web as imagens das cenas novas ou mudadas. */
/** openScene: a cena aberta na prévia (a primeira é 1), para o chat entender "esta cena". */
export async function adjust(id: string, request: string, openScene?: number) {
  if (!request?.trim()) throw new AppError('Escreva o que quer mudar', 400, 'VALIDATION')
  const project = await getProject(id)
  const style = await getStyle(project.styleId)
  const sfx = await listSounds('sfx')
  const out = await adjustBeats({
    request: request.trim(),
    beats: project.beats,
    narration: project.narration,
    settings: project.settings,
    style,
    sounds: sfx.map(s => ({ id: s.id, name: s.name })),
    openScene,
    subject: subjectOf(project),
    tier: project.tier ? { character: project.tier.character, rank: project.tier.rank } : undefined,
  })
  // "põe o Garou no B" (ADR 0036): só o quadro muda
  if (out.tierRank && project.tier) project.tier = { ...project.tier, rank: out.tierRank }

  const changed = out.beats !== project.beats

  project.undo = [project.beats, ...project.undo].slice(0, MAX_UNDO)
  project.narration = out.narration
  project.settings = out.settings as ProjectSettings
  if (changed) {
    project.beats = out.beats
    // a cena nova, ou com outra busca, chega sem imagem (cleanBeats)
    if (project.beats.some(needsImage)) await fillFromWeb(project)
  }
  if (changed) project.beats = await refreshSfx(id, project.beats)
  project.history = [
    ...project.history,
    { id: generateId('adj'), request: request.trim(), reply: out.reply, at: new Date().toISOString(), ai: out.ai },
  ]
  return save(project)
}

/** A Revisão trocou a fileira do personagem da tier list (ADR 0036): muda o quadro deste vídeo e dos seguintes. */
export async function setTierRank(id: string, rank: TierRank) {
  const project = await getProject(id)
  if (!project.tier) throw new AppError('Este vídeo não é uma tier list', 400, 'VALIDATION')
  project.tier = { ...project.tier, rank }
  return save(project)
}

/** O quadro da tier list deste vídeo: os vídeos da série criados antes dele, mais ele (ADR 0036, 3C). */
export async function getTierBoard(id: string) {
  const project = await getProject(id)
  return tierBoard(project, await storage.findAll()) ?? null
}

export async function undo(id: string) {
  const project = await getProject(id)
  const [previous, ...rest] = project.undo
  if (!previous) throw new AppError('Nada para desfazer', 400, 'NOTHING_TO_UNDO')
  project.beats = previous
  project.undo = rest
  project.narration = previous.map(b => b.say).join(' ')
  project.history = [
    ...project.history,
    { id: generateId('adj'), request: 'Desfazer', reply: 'Voltei para a versão anterior.', at: new Date().toISOString() },
  ]
  await syncUsage(id, previous)
  return save(project)
}

/** Tela 05: o usuário escolheu a imagem de uma batida. */
export async function setBeatImage(id: string, beatId: string, imageId: string | null) {
  const project = await getProject(id)
  project.beats = project.beats.map((b: Beat) =>
    b.id === beatId
      ? imageId
        ? { ...b, imageId, imageStatus: 'match' as const, locked: true }
        : { ...b, locked: true, imageStatus: b.imageId ? ('match' as const) : b.imageStatus }
      : b,
  )
  await syncUsage(id, project.beats)
  return save(project)
}

/** Cenas que ainda precisam de imagem: sem imagem, ou com uma parecida que o usuário não aprovou. */
// a cena do quadro da tier list não tem imagem: o quadro é desenhado no vídeo (ADR 0036)
// nem a cena da virada com clipe: o clipe é o visual dela (ADR 0039)
const needsImage = (b: Beat) => !b.locked && !b.tier && typeof b.pivot?.clipId !== 'string' && b.imageStatus !== 'match'

/** Fontes cujos personagens vêm das etiquetas (Danbooru) ou do cadastro (AniList), e não de um título qualquer. */
const trustedSource = (img: WebImage) => (img.source === 'danbooru' || img.source === 'anilist') && !!img.characters?.length

/** Sugestões por cena mostradas à IA (metade fanart, ver `pickCandidates`), e cenas por chamada de visão (≈ 24 miniaturas). */
const PER_SCENE = 6
const SCENES_PER_CALL = 4

/** 3 por vez: rápido sem abusar das fontes. */
async function inParallel<T>(items: T[], work: (item: T) => Promise<void>) {
  const queue = [...items]
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item)
  }
  await Promise.all([worker(), worker(), worker()])
}

/** "Preencher sozinho" na tela de troca de imagem: busca na web as cenas que faltam e grava. */
export async function autoFillImages(id: string) {
  const project = await getProject(id)
  const { results, total } = await fillFromWeb(project)
  await syncUsage(id, project.beats)
  const saved = await save(project)
  const added = results.filter(r => r.ok).length
  logger.info(`🖼️ Imagens automáticas em ${id}: ${added} de ${total}`)
  return { project: saved, added, total, results }
}

/**
 * Preenche as cenas sem imagem com sugestões da internet (ADR 0020), no projeto em memória (quem chama grava):
 * 1. busca (o meme ou a variação primeiro, quando a cena pede) e separa até 4 candidatas;
 * 2. a IA olha as miniaturas, várias cenas por chamada, e escolhe a que mostra o personagem certo, ou nenhuma;
 * 3. importa a escolhida, que é catalogada em segundo plano (ADR 0017).
 * Se a IA de visão não responder, usa a mais bem colocada, sem marcar os personagens como conferidos.
 * A imagem escolhida não fica travada: "Escolher de novo" busca outra. Travada é só a que o usuário escolheu.
 */
async function fillFromWeb(project: ShortProject) {
  const pending = project.beats.filter(needsImage)
  const results: { beatId: string; ok: boolean; message: string }[] = []
  const context = `${project.theme} ${project.title}`
  const { suggestiveImages: suggestive } = await getAppSettings()
  const search = (query: string, beat: Beat, tags: string[]) =>
    searchWebImages({ query, characters: beat.characters, tags, subject: project.subject, context })

  // 1. busca
  const options = new Map<string, WebImage[]>()
  await inParallel(pending, async beat => {
    try {
      const literal = await search(beat.query || beat.text, beat, beat.searchTags ?? [])
      const twist = beat.twist ? await search(beat.twist.query, beat, beat.twist.tags ?? []).catch(() => null) : null
      const wanted = beat.characters.length
      const list = twist
        ? [...pickCandidates(twist.images, wanted, PER_SCENE).slice(0, 2), ...pickCandidates(literal.images, wanted, PER_SCENE)]
        : pickCandidates(literal.images, wanted, PER_SCENE)
      const unique = list.filter((img, i) => list.findIndex(o => o.url === img.url) === i).slice(0, PER_SCENE)
      if (unique.length) options.set(beat.id, unique)
      else results.push({ beatId: beat.id, ok: false, message: `Nada encontrado para “${beat.query}”` })
    } catch (error: any) {
      results.push({ beatId: beat.id, ok: false, message: `“${beat.text}”: ${String(error.message).slice(0, 80)}` })
    }
  })

  // 2. a IA olha as miniaturas (só as que o servidor consegue baixar)
  const scenes: { beat: Beat; shown: WebImage[]; thumbs: { data: Buffer; mimeType: string }[] }[] = []
  await inParallel(
    pending.filter(b => options.has(b.id)),
    async beat => {
      const shown: WebImage[] = []
      const thumbs: { data: Buffer; mimeType: string }[] = []
      for (const img of options.get(beat.id)!) {
        const thumb = await fetchThumb(img.thumb).catch(() => null)
        if (!thumb) continue
        shown.push(img)
        thumbs.push({ data: thumb.data, mimeType: thumb.type })
      }
      scenes.push({ beat, shown, thumbs })
    },
  )
  scenes.sort((a, b) => pending.indexOf(a.beat) - pending.indexOf(b.beat))

  const chosen = new Map<string, { img: WebImage; checked: boolean; reason?: string; characters?: string[] }>()
  let ai: AiCredit | undefined
  for (let i = 0; i < scenes.length; i += SCENES_PER_CALL) {
    const batch = scenes.slice(i, i + SCENES_PER_CALL)
    const viewable = batch.filter(s => s.thumbs.length)
    // sem miniatura para olhar: fica para o usuário, em vez de entrar às cegas
    batch
      .filter(s => !s.thumbs.length)
      .forEach(s => results.push({ beatId: s.beat.id, ok: false, message: `“${s.beat.text}”: não deu para conferir as sugestões; escolha na tela de troca` }))
    if (!viewable.length) continue
    try {
      const out = await pickWebImagesWithAI(
        viewable.map(s => ({ beat: s.beat, thumbs: s.thumbs })),
        { title: project.title, subject: subjectOf(project), suggestive },
      )
      ai = out.ai
      viewable.forEach((s, k) => {
        const pick = out.picks[k]
        if (pick.index !== null) chosen.set(s.beat.id, { img: s.shown[pick.index], checked: true, reason: pick.reason, characters: pick.characters })
        else
          results.push({
            beatId: s.beat.id,
            ok: false,
            message: `“${s.beat.text}”: nenhuma sugestão mostra ${s.beat.characters.join(' e ') || s.beat.query}; escolha na tela de troca`,
          })
      })
    } catch (error: any) {
      logger.warn(`⚠️ A visão não escolheu as imagens (${String(error.message).slice(0, 100)}); usando a mais bem colocada`)
      for (const s of viewable) chosen.set(s.beat.id, { img: s.shown[0], checked: false })
    }
  }

  // 3. importa a escolhida; a mesma imagem não entra em duas cenas
  const used = new Set<string>()
  const toImport: Beat[] = []
  for (const beat of pending) {
    const pick = chosen.get(beat.id)
    if (!pick) continue
    if (used.has(pick.img.url)) {
      results.push({ beatId: beat.id, ok: false, message: `“${beat.text}”: a melhor sugestão já está em outra cena; escolha na tela de troca` })
      continue
    }
    used.add(pick.img.url)
    toImport.push(beat)
  }
  await inParallel(toImport, async beat => {
    const { img: pick, checked, reason, characters: seen = [] } = chosen.get(beat.id)!
    try {
      const fromSource = trustedSource(pick)
      const img = await importImageFromUrl(pick.url, {
        fallbackUrl: pick.thumb !== pick.url ? pick.thumb : undefined,
        name: pick.title.slice(0, 40),
        // personagens só os conferidos: os que a visão viu, ou as etiquetas da fonte; nunca só os que a cena pediu
        characters: checked && seen.length ? seen : fromSource ? pick.characters : [],
        charactersChecked: (checked && seen.length > 0) || fromSource,
        catalog: 'background',
      })
      const b = project.beats.find(x => x.id === beat.id)!
      b.imageId = img.id
      b.imageStatus = 'match'
      const twist = beat.twist && options.get(beat.id)!.indexOf(pick) < 2 ? ` (${beat.twist.kind === 'meme' ? 'meme' : 'variação'})` : ''
      const note = checked ? (reason ? ` · ${reason}` : '') : ' · sem conferir: a IA de visão não respondeu'
      results.push({ beatId: beat.id, ok: true, message: `“${beat.text}” → ${pick.title}${twist}${note}` })
    } catch (error: any) {
      results.push({ beatId: beat.id, ok: false, message: `“${beat.text}”: ${String(error.message).slice(0, 80)}` })
    }
  })

  if (ai) project.ai = { ...project.ai, images: ai }
  return { results, total: pending.length, ai }
}

/** Editor: o fundo da cena (tela cheia, inteira, as molduras) ou automático (null). */
export async function setBeatFraming(id: string, beatId: string, framing: FramingChoice | null) {
  const project = await getProject(id)
  const beat = project.beats.find(b => b.id === beatId)
  if (!beat) throw new AppError('Cena não encontrada', 404, 'NOT_FOUND')
  if (framing) beat.framing = framing
  else delete beat.framing
  return save(project)
}

/**
 * Editor: um efeito da cena (ADR 0037): movimento, transição, foco do zoom ou destaque. value null =
 * automático (o que a IA fez). `scope` aplica também nas outras cenas, ou nas do mesmo personagem.
 * field 'all' com null tira todas as escolhas da cena.
 */
export async function setBeatChoice(id: string, beatId: string, field: ChosenField | 'all', value: string | null, scope: ChoiceScope) {
  const project = await getProject(id)
  if (!project.beats.some(b => b.id === beatId)) throw new AppError('Cena não encontrada', 404, 'NOT_FOUND')
  if (field === 'all') {
    project.beats = clearChoices(project.beats, beatId)
    return save(project)
  }
  if (!validChoice(field, value)) throw new AppError('Opção inválida para esse efeito', 400, 'VALIDATION')
  project.beats = applyChoice(project.beats, beatId, field, value as ChosenEffects[ChosenField] | null, scope)
  return save(project)
}

/**
 * Editor: o usuário escolhe o efeito sonoro de uma cena. sfxId = um som da biblioteca,
 * null = sem som, 'auto' = deixa a montagem escolher de novo.
 */
export async function setBeatSfx(id: string, beatId: string, sfxId: string | null) {
  const project = await getProject(id)
  const index = project.beats.findIndex(b => b.id === beatId)
  if (index < 0) throw new AppError('Cena não encontrada', 404, 'NOT_FOUND')
  const sounds = await listSounds('sfx')
  const beat = project.beats[index]
  if (sfxId === 'auto') {
    const uses = new Map<string, number>()
    project.beats.forEach(b => b.sfxId && uses.set(b.sfxId, (uses.get(b.sfxId) ?? 0) + 1))
    project.beats[index] = { ...beat, sfxLocked: false, sfxId: pickSfx({ ...beat, sfxLocked: false, sfxId: undefined }, index, sounds, uses) }
  } else {
    if (sfxId && !sounds.some(s => s.id === sfxId)) throw new AppError('Esse efeito não está na biblioteca', 400, 'VALIDATION')
    project.beats[index] = { ...beat, sfxId: sfxId ?? undefined, sfxLocked: true }
  }
  // o volume da cena foi acertado para o som de antes
  if (project.beats[index].sfxId !== beat.sfxId) delete project.beats[index].sfxVolume
  return save(project)
}

/** Editor: o volume do efeito nesta cena (0 a 2, multiplica o do vídeo); null ou 1 = normal. */
export async function setBeatSfxVolume(id: string, beatId: string, volume: number | null) {
  const project = await getProject(id)
  const beat = project.beats.find(b => b.id === beatId)
  if (!beat) throw new AppError('Cena não encontrada', 404, 'NOT_FOUND')
  if (volume === null || volume === 1) delete beat.sfxVolume
  else beat.sfxVolume = Math.min(2, Math.max(0, volume))
  return save(project)
}

export async function saveAudio(id: string, data: Buffer, ext: string) {
  const project = await getProject(id)
  await fs.mkdir(AUDIO_DIR, { recursive: true })
  if (project.audioFile) await fs.unlink(path.join(AUDIO_DIR, project.audioFile)).catch(() => undefined)
  project.audioFile = `${id}_${Date.now()}${ext}`
  project.audioDuration = undefined
  project.transcript = { audioFile: project.audioFile, status: 'pendente' }
  await fs.writeFile(path.join(AUDIO_DIR, project.audioFile), data)
  const saved = await save(project)
  queueTranscription(id)
  return saved
}

// ── Transcrição da voz (ADR 0018) ─────────────────────────
// Fila em memória, um áudio por vez: o Whisper ocupa todos os núcleos do processador.

const transcribeQueue: string[] = []
let transcribing = false

/** Transcreve (de novo) o áudio do projeto em segundo plano. */
export async function requestTranscription(id: string) {
  const project = await getProject(id)
  if (!project.audioFile) throw new AppError('Envie a sua voz primeiro', 400, 'NO_AUDIO')
  project.transcript = { audioFile: project.audioFile, status: 'pendente' }
  await storage.save(project)
  queueTranscription(id)
  return project
}

function queueTranscription(id: string) {
  if (!transcribeQueue.includes(id)) transcribeQueue.push(id)
  void drainTranscriptions()
}

async function drainTranscriptions() {
  if (transcribing) return
  transcribing = true
  try {
    for (let id = transcribeQueue.shift(); id; id = transcribeQueue.shift()) await runTranscription(id)
  } finally {
    transcribing = false
  }
}

/**
 * Grava o andamento relendo o projeto antes: o usuário pode ter editado enquanto o Whisper
 * trabalhava. Se o áudio mudou (ou o projeto foi apagado), a transcrição não vale e nada é gravado.
 * Usa o storage direto: não é uma edição do usuário, então o updatedAt não muda.
 */
async function setTranscript(id: string, audioFile: string, changes: Partial<Transcript>) {
  const project = await storage.findById(id)
  if (!project || project.audioFile !== audioFile) return
  project.transcript = { ...project.transcript, ...changes, audioFile } as Transcript
  await storage.save(project)
}

async function runTranscription(id: string) {
  const project = await storage.findById(id)
  const audioFile = project?.audioFile
  if (!project || !audioFile) return
  // as gravações em fila, uma depois da outra: um aviso de andamento atrasado não sobrescreve o resultado
  let writing = Promise.resolve()
  const write = (changes: Partial<Transcript>) => (writing = writing.then(() => setTranscript(id, audioFile, changes)))
  const started = Date.now()
  try {
    write({ status: 'transcrevendo', stage: undefined, progress: undefined, error: undefined })
    const { words, silences } = await transcribeAudio(path.join(AUDIO_DIR, audioFile), (stage, progress) => write({ stage, progress }))
    if (words.length === 0) throw new Error('o Whisper não ouviu nenhuma palavra no áudio')
    write({ status: 'pronto', stage: undefined, progress: undefined, words, silences, model: WHISPER_MODEL, at: new Date().toISOString() })
    logger.info(
      `🎙️ Voz de ${id} transcrita: ${words.length} palavras e ${silences.length} silêncios em ${((Date.now() - started) / 1000).toFixed(1)}s`,
    )
  } catch (error: any) {
    logger.error(`❌ Transcrição de ${id}: ${error.message}`)
    write({ status: 'erro', stage: undefined, progress: undefined, error: String(error.message ?? error).slice(0, 300) })
  }
  await writing
}

/** Ao subir o servidor: volta para a fila o que ficou pela metade. */
export async function resumeTranscriptions() {
  const pending = (await storage.findAll()).filter(
    p => p.audioFile && p.transcript?.audioFile === p.audioFile && (p.transcript.status === 'pendente' || p.transcript.status === 'transcrevendo'),
  )
  if (pending.length) logger.info(`🎙️ Retomando a transcrição de ${pending.length} projeto(s)`)
  pending.forEach(p => queueTranscription(p.id))
}

export async function deleteProject(id: string) {
  const project = await getProject(id)
  if (project.audioFile) await fs.unlink(path.join(AUDIO_DIR, project.audioFile)).catch(() => undefined)
  if (project.render) await fs.unlink(path.join(RENDERS_DIR, project.render.file)).catch(() => undefined)
  await forgetProject(id)
  await syncSoundUsage(id, new Set())
  return storage.delete(id)
}

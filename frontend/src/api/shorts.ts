// Cliente do fluxo tema → Short. Os tipos espelham backend/src/services/shorts/types.ts.
import api from '../services/api'

export type Pace = 'calmo' | 'normal' | 'rapido' | 'frenetico'
export type EffectsLevel = 'poucos' | 'medida' | 'muitos'
/** 'completa' = o bloco com a palavra falada acendendo; 'palavra' = uma por vez (ADR 0040). */
export type CaptionMode = 'completa' | 'palavra' | 'sem'
export type CaptionSize = 'pequena' | 'media' | 'grande'
export type CaptionAnim = 'destaque' | 'pop' | 'salto' | 'placa'
export type MusicMood = 'tensa' | 'animada' | 'calma' | 'sem'
export type ImageType = 'manga' | 'anime' | 'fanart' | 'tanto-faz'

export interface ShortStyle {
  id: string
  name: string
  summary: string
  hook: string
  builtIn: boolean
  pace: Pace
  effects: EffectsLevel
  music: MusicMood
  imageType: ImageType
  notes: string
}

export type SceneKind = 'full' | 'evidence'
export type Effect = 'none' | 'arrow' | 'cross' | 'circle'
/** 'still' = parado (ADR 0037). */
export type Motion = 'zoom-in' | 'zoom-out' | 'shake' | 'pan' | 'still'
/** Como a cena entra, no corte que vem da anterior (ADR 0037); sem valor, o ritmo decide. */
export type Transition = 'cut' | 'flash' | 'flash-black' | 'shake' | 'zoom'
/** Efeitos que o usuário escolheu na cena (ADR 0037), por cima dos da IA; focus '' = a imagem inteira. */
export interface ChosenEffects {
  motion?: Motion
  transition?: Transition
  focus?: string
  effect?: Effect
}
export type ChosenField = keyof ChosenEffects
/** Em quais cenas a escolha vale. */
export type ChoiceScope = 'cena' | 'todas' | 'personagem'
export type ImageStatus = 'match' | 'similar' | 'missing'
/** Fundo escolhido na revisão: tela cheia, inteira, moldura no quadriculado ou moldura sobre a imagem (ADR 0022). */
export type FramingChoice = 'cover' | 'fit' | 'frame' | 'frame-blur'

export interface Beat {
  id: string
  say: string
  text: string
  query: string
  /** Etiquetas do Danbooru que a IA escreveu para achar a imagem na internet */
  searchTags?: string[]
  characters: string[]
  scene: SceneKind
  effect: Effect
  motion: Motion
  focus?: string
  imageId?: string
  imageStatus: ImageStatus
  sfx?: string
  sfxId?: string
  /** o usuário escolheu o som (editor ou chat); a montagem não troca */
  sfxLocked?: boolean
  /** Ajuste do volume do efeito nesta cena: multiplica o do vídeo (0 a 2; sem valor = 1). */
  sfxVolume?: number
  locked?: boolean
  /** Meme ou variação do personagem que a montagem procura primeiro (ADR 0020). */
  twist?: { kind: 'meme' | 'variacao'; query: string; tags?: string[] }
  /** Fundo escolhido na revisão; sem valor, o automático decide (ADR 0020 e 0022). */
  framing?: FramingChoice
  /** Como a cena entra (a IA ou o chat); sem valor, o ritmo decide. */
  transition?: Transition
  /** O que o usuário escolheu na cena (ADR 0037). */
  chosen?: ChosenEffects
  /** Cena da tier list (ADR 0036), no lugar da imagem: o quadro, ou a revelação da fileira. */
  tier?: 'quadro' | 'revelacao'
  /** A cena da virada (ADR 0039): o roteiro marca, a montagem põe um clipe do meio. */
  pivot?: PivotScene
}

/** A cena da virada (ADR 0039): a frase do canal no fim do gancho; o visual é um clipe do rodízio. */
export interface PivotScene {
  phrase: string
  /** o clipe do meio; null = "Sem virada aqui" (a cena volta a ter imagem); sem o campo, a montagem ainda não escolheu */
  clipId?: string | null
  /** o usuário escolheu o clipe (ou nenhum) */
  locked?: boolean
  /** neste vídeo, por cima dos do clipe */
  trim?: ClipTrim
  volume?: number
}

/** O clipe da virada ocupa a cena: ela não precisa de imagem. */
export const hasPivotClip = (b: Pick<Beat, 'pivot'>) => typeof b.pivot?.clipId === 'string'

/** Os formatos de vídeo (ADR 0036; a curiosidade é do ADR 0042). */
export type VideoFormat = 'opiniao' | 'tierlist' | 'versus' | 'ese' | 'mito' | 'antesdepois' | 'curiosidade'
export const FORMAT_NAME: Record<VideoFormat, string> = {
  opiniao: 'opinião com provas',
  tierlist: 'tier list',
  versus: 'X contra Y',
  ese: 'E se…',
  mito: 'mito ou verdade',
  antesdepois: 'antes e depois',
  curiosidade: 'curiosidade',
}

/** As fileiras, como no TierMaker (ADR 0036). */
export const TIER_RANKS = ['S', 'A', 'B', 'C', 'D'] as const
export type TierRank = (typeof TIER_RANKS)[number]

export interface TierEntry {
  series: string
  character: string
  rank: TierRank
  portrait?: string
}

/** O quadro de um vídeo da tier list: os vídeos da série feitos antes dele, mais ele. */
export interface TierBoard {
  series: string
  previous: TierEntry[]
  current: TierEntry
  part: number
}


export interface ProjectSettings {
  pace: Pace
  effects: EffectsLevel
  /** Liga/desliga da legenda (ADR 0040). */
  caption: CaptionMode
  /** Tamanho da legenda; sem valor = 'media'. */
  captionSize?: CaptionSize
  /** Animação da palavra falada; sem valor = 'destaque'. */
  captionAnim?: CaptionAnim
  /** Bordão de abertura (Biblioteca → Bordões); toca antes da narração. null = sem abertura. */
  intro?: string | null
  /** Bordão do final; null = sem final. */
  outro?: string | null
  /** Volume de todos os efeitos sonoros do vídeo (0 a 1; sem valor = 0,75). */
  sfxVolume?: number
}

/** Quem respondeu um pedido de IA (salvo no projeto pelo backend). */
export interface AiCredit {
  provider: 'gemini' | 'claude' | 'claude-code'
  model: string
  /** o primeiro da fila falhou e esta IA entrou de reserva */
  fallback: boolean
  /** buscas na web feitas antes de responder */
  searches?: number
  /** O que foi buscado, na ordem (ADR 0019). */
  queries?: string[]
  at: string
}

/** Tom do roteiro (ADR 0019): como a narração fala e argumenta. */
export interface Tone {
  id: string
  name: string
  /** Uma frase; aparece no chip do Novo vídeo. */
  summary: string
  /** A instrução completa que vai para a IA. */
  guide: string
  builtIn: boolean
  createdBy?: 'usuario' | 'ia'
  updatedAt?: string
}

/** "claude-sonnet-5-5" → "Claude Sonnet 5.5"; "gemini-2.5-flash" → "Gemini 2.5 Flash" */
export function aiName(ai: AiCredit) {
  const pretty = ai.model
    .replace(/^claude-/, 'Claude ')
    .replace(/-(\d+)-(\d+)$/, ' $1.$2')
    .replace(/^gemini-/, 'Gemini ')
    .split(/[\s-]+/)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
  const where = ai.provider === 'claude-code' ? ' (seu plano)' : ai.provider === 'claude' ? ' (API)' : ''
  return pretty + where
}

/** Detalhes que aparecem junto do nome: reserva e buscas na web. */
export function aiDetails(ai: AiCredit) {
  const parts: string[] = []
  if (ai.fallback) parts.push('reserva, o Gemini estava fora')
  if (ai.searches !== undefined) {
    parts.push(ai.searches === 0 ? 'sem pesquisar na web' : `${ai.searches} ${ai.searches === 1 ? 'busca' : 'buscas'} na web`)
  }
  return parts
}

export interface AdjustEntry {
  id: string
  request: string
  reply: string
  at: string
  ai?: AiCredit
}

export type ProjectStatus = 'roteiro' | 'revisao' | 'salvo' | 'agendado' | 'publicado'

export interface ShortProject {
  id: string
  title: string
  theme: string
  /** A obra do vídeo (ADR 0024); projetos antigos não têm, e aí vale o tema. */
  subject?: string
  /** O formato (ADR 0036); sem o campo, opinião com provas. */
  format?: VideoFormat
  /** Só na tier list: o personagem do vídeo e a fileira. */
  tier?: TierEntry
  /** A rival que o tema põe contra a personagem principal (ADR 0042). */
  rival?: string
  /** Só na curiosidade (ADR 0042): onde o detalhe aparece e quem confirma o sentido. */
  source?: string
  /** O usuário conferiu a fonte da curiosidade (o item do checklist). */
  sourceChecked?: boolean
  styleId: string
  duration: number
  tone: string
  /** O tom da biblioteca usado e uma cópia da instrução dele (ADR 0019). */
  toneId?: string
  toneGuide?: string
  narration: string
  beats: Beat[]
  settings: ProjectSettings
  status: ProjectStatus
  audioFile?: string
  /** null = sem música (escolha do usuário); undefined = a montagem escolhe */
  musicId?: string | null
  audioDuration?: number
  postCaption?: string
  /** Último MP4 renderizado; key = hash da composição (muda quando o vídeo muda). */
  render?: { file: string; key: string; at: string }
  /** O agendamento no Instagram, cópia do que está no publicador (ADR 0043). */
  scheduled?: ScheduledPost
  /** Onde o vídeo já foi publicado. */
  published?: {
    instagram?: { id: string; url?: string; at: string }
    youtube?: { id: string; url: string; at: string }
  }
  history: AdjustEntry[]
  /** Qual IA escreveu o roteiro e qual escolheu as imagens. */
  ai?: { script?: AiCredit; images?: AiCredit }
  undo: Beat[][]
  /** O que o Whisper ouviu na voz, com o tempo de cada palavra (ADR 0018). */
  transcript?: Transcript
  /** Criado sozinho (ADR 0026); sem valor = criado à mão. */
  autopilot?: Autopilot
  createdAt: string
  updatedAt: string
}

/** Etapa da criação autônoma depois que o projeto existe; pronto = só falta a voz. */
export interface Autopilot {
  stage: 'montagem' | 'imagens' | 'pronto'
  error?: string
  ideaId?: string
  /** O debate das IAs que escolheu o tema (ADR 0027) e por que elas o acharam bom. */
  debateId?: string
  why?: string
  /** A revisão do roteiro pelas IAs (ADR 0034): se aprovou, em quantas versões e o que sobrou. */
  review?: { approved: boolean; versions: number; problems: string[] }
  startedAt: string
}

/** Um passo da revisão do roteiro (ADR 0034): uma versão da Roteirista ou a revisão da Estrategista. */
export interface ReviewStep {
  kind: 'roteiro' | 'revisao'
  version: number
  text: string
  approved?: boolean
  problems?: string[]
  ai?: AiCredit
  at: string
}

export interface ScriptReview {
  status: 'revisando' | 'aprovado' | 'reprovado' | 'erro'
  steps: ReviewStep[]
  thinking?: 'roteiro' | 'revisao'
}

/** Um vídeo sendo criado sozinho (ADR 0026). */
export interface AutopilotJob {
  id: string
  stage: 'fila' | 'ideia' | 'debate' | 'roteiro' | 'revisao' | 'montagem' | 'imagens' | 'pronto' | 'erro' | 'sem-acordo' | 'parado'
  ideaId?: string
  /** O debate das IAs que escolhe a ideia, quando o vídeo não veio de um cartão (ADR 0027). */
  debateId?: string
  title?: string
  projectId?: string
  error?: string
  startedAt: string
  updatedAt: string
}

/** O que está acontecendo agora em cada etapa, como a tela mostra. */
export const JOB_STAGE_LABEL: Record<AutopilotJob['stage'], string> = {
  fila: 'na fila',
  ideia: 'lendo a ideia',
  debate: 'as IAs estão debatendo o tema',
  roteiro: 'escrevendo o roteiro (com pesquisa)',
  revisao: 'a Estrategista está revisando o roteiro (com pesquisa)',
  montagem: 'montando as cenas',
  imagens: 'procurando as imagens que faltam',
  pronto: 'pronto · falta gravar a voz',
  erro: 'parou',
  'sem-acordo': 'as IAs não chegaram a um acordo; nenhum vídeo foi criado',
  parado: 'você parou o debate; nenhum vídeo foi criado',
}

export const jobActive = (job: AutopilotJob) => job.stage !== 'pronto' && job.stage !== 'erro' && job.stage !== 'sem-acordo' && job.stage !== 'parado'

/** Uma palavra ouvida pelo Whisper; tempos em segundos desde o começo do áudio. */
export interface TranscriptWord {
  text: string
  start: number
  end: number
}

/** Um trecho de silêncio do áudio, em segundos (ADR 0041). */
export interface Silence {
  start: number
  end: number
}

export interface Transcript {
  /** O áudio transcrito; se for outro que o do projeto, a transcrição não vale mais. */
  audioFile: string
  status: 'pendente' | 'transcrevendo' | 'pronto' | 'erro'
  stage?: 'baixando' | 'transcrevendo'
  progress?: number
  words?: TranscriptWord[]
  /** Os silêncios do áudio (ADR 0041); transcrições antigas não têm. */
  silences?: Silence[]
  error?: string
  model?: string
  at?: string
}

export interface WhisperStatus {
  state: 'ausente' | 'baixando' | 'pronto' | 'erro'
  progress?: number
  error?: string
  model: string
  sizeMb: number
}

export interface Region {
  label: string
  x: number
  y: number
  w: number
  h: number
}

/** video = episódio ou trecho enviado; cena = um momento desse vídeo (o que entra nas batidas). */
export type MediaKind = 'imagem' | 'meme' | 'print' | 'logo' | 'video' | 'cena'

export interface VideoProcessing {
  stage: 'preparando' | 'cortes' | 'catalogando' | 'pronto' | 'erro'
  progress: number
  error?: string
}

/** Sugestão da internet para uma cena (GET /library/web-search). */
export interface WebImage {
  id: string
  thumb: string
  url: string
  width?: number
  height?: number
  source: 'google' | 'web' | 'manga' | 'anilist' | 'danbooru'
  title: string
  page?: string
  characters?: string[]
}

export interface WebSearchResult {
  images: WebImage[]
  searched: string[]
  google: boolean
}

export const WEB_SOURCE_LABEL: Record<WebImage['source'], string> = {
  google: 'Google',
  web: 'Internet',
  manga: 'Mangá',
  anilist: 'Arte oficial',
  danbooru: 'Danbooru',
}

export interface LibraryImage {
  id: string
  /** Arquivo da imagem (numa imagem grande, a versão reduzida para o vídeo); no vídeo e nas cenas, o vídeo. */
  file: string
  /** A imagem como veio, quando `file` é a versão reduzida. */
  original?: string
  /** Miniatura para capas e grades; no vídeo e nas cenas, um quadro. */
  thumb?: string
  /** Trecho do vídeo, em segundos (só nas cenas). */
  clip?: { start: number; end: number }
  videoId?: string
  duration?: number
  processing?: VideoProcessing
  hint?: string
  name: string
  kind: MediaKind
  characters: string[]
  tags: string[]
  description: string
  regions: Region[]
  usedIn: string[]
  catalogued: boolean
  /** Na fila da catalogação em segundo plano (a imagem já pode ser usada). */
  cataloguing?: boolean
  /** Personagens conferidos (pela IA, por você ou pela fonte); só assim contam na montagem (ADR 0020). */
  charactersChecked?: boolean
  /** Tamanho em pixels; decide o enquadramento no vídeo. */
  width?: number
  height?: number
  source?: string
  createdAt: string
}

export type SoundKind = 'sfx' | 'musica'

export interface SoundItem {
  id: string
  file: string
  name: string
  kind: SoundKind
  tags: string[]
  usedIn: string[]
  source?: string
  createdAt: string
}


export interface AssemblyLogEntry {
  beatId: string
  message: string
  status: ImageStatus
  /** Na linha 'ia': qual IA escolheu as imagens */
  ai?: AiCredit
}

/** O que se mostra como imagem: a miniatura nos vídeos e cenas, o próprio arquivo nas imagens. */
export const imageUrl = (img: Pick<LibraryImage, 'file' | 'thumb'>) => `/api/library/files/${img.thumb ?? img.file}`
/** O arquivo em si (o vídeo, nas cenas). */
export const mediaUrl = (img: Pick<LibraryImage, 'file'>) => `/api/library/files/${img.file}`
export const isClip = (img: Pick<LibraryImage, 'kind'>) => img.kind === 'cena'
/** Miniatura de uma sugestão da internet, carregada pelo backend (o CDN do Danbooru recusa o navegador). */
export const webThumbUrl = (img: Pick<WebImage, 'thumb'>) => `/api/library/web-thumb?url=${encodeURIComponent(img.thumb)}`
export const soundUrl = (s: Pick<SoundItem, 'file'>) => `/api/sounds/files/${s.file}`
export const audioUrl = (p: Pick<ShortProject, 'audioFile'>) => (p.audioFile ? `/api/shorts/audio/${p.audioFile}` : undefined)

/** Mensagem de erro legível a partir de um erro do axios. */
export function errorMessage(error: unknown): string {
  const e = error as { response?: { data?: { error?: { message?: string } } }; message?: string }
  return e.response?.data?.error?.message ?? e.message ?? 'Algo deu errado'
}

const data = <T,>(p: Promise<{ data: { data: T } }>) => p.then(r => r.data.data)

export const shortsApi = {
  listProjects: () => data<ShortProject[]>(api.get('/shorts/projects')),
  getProject: (id: string) => data<ShortProject>(api.get(`/shorts/projects/${id}`)),
  createProject: (input: { theme: string; styleId: string; duration: number; toneId: string; narration?: string }) =>
    data<ShortProject>(api.post('/shorts/projects', input, { timeout: 180000 })),
  /** `settings` pode vir pela metade: o servidor junta com o que já está salvo. */
  updateProject: (id: string, changes: Partial<Omit<ShortProject, 'settings'>> & { settings?: Partial<ProjectSettings> }) =>
    data<ShortProject>(api.put(`/shorts/projects/${id}`, changes)),
  deleteProject: (id: string) => api.delete(`/shorts/projects/${id}`),
  assemble: (id: string) => data<{ project: ShortProject; log: AssemblyLogEntry[] }>(api.post(`/shorts/projects/${id}/assemble`)),
  /** scene: a cena aberta na prévia (a primeira é 1), para o chat entender "esta cena". */
  adjust: (id: string, request: string, scene?: number) => data<ShortProject>(api.post(`/shorts/projects/${id}/adjust`, { request, scene })),
  undo: (id: string) => data<ShortProject>(api.post(`/shorts/projects/${id}/undo`)),
  /** O quadro da tier list do vídeo (ADR 0036); null se não é tier list. */
  tierBoard: (id: string) => data<TierBoard | null>(api.get(`/shorts/projects/${id}/tier-board`)),
  setTierRank: (id: string, rank: TierRank) => data<ShortProject>(api.put(`/shorts/projects/${id}/tier`, { rank })),
  /** Transcreve (de novo) a voz em segundo plano; acompanhe pelo project.transcript. */
  transcribe: (id: string) => data<ShortProject>(api.post(`/shorts/projects/${id}/transcribe`)),
  whisperStatus: () => data<WhisperStatus>(api.get('/shorts/whisper')),
  installWhisper: () => data<WhisperStatus>(api.post('/shorts/whisper/install')),
  setBeatImage: (id: string, beatId: string, imageId: string | null) =>
    data<ShortProject>(api.put(`/shorts/projects/${id}/beats/${beatId}/image`, { imageId })),
  /** framing null = automático (ADR 0020). */
  setBeatFraming: (id: string, beatId: string, framing: FramingChoice | null) =>
    data<ShortProject>(api.put(`/shorts/projects/${id}/beats/${beatId}/framing`, { framing })),
  /** Um efeito da cena (ADR 0037); value null = automático; field 'all' com null = voltar ao que a IA fez. */
  setBeatChoice: (id: string, beatId: string, field: ChosenField | 'all', value: string | null, scope: ChoiceScope = 'cena') =>
    data<ShortProject>(api.put(`/shorts/projects/${id}/beats/${beatId}/choice`, { field, value, scope })),
  /** Efeito sonoro de uma cena: id de um som, null = sem som, 'auto' = a montagem escolhe. */
  setBeatSfx: (id: string, beatId: string, sfxId: string | null) =>
    data<ShortProject>(api.put(`/shorts/projects/${id}/beats/${beatId}/sfx`, { sfxId })),
  /** Cria um vídeo sozinho (ADR 0026): da ideia, ou sem ela (o app escolhe ou faz um brainstorm). */
  startAutopilot: (ideaId?: string) => data<AutopilotJob>(api.post('/shorts/autopilot', { ideaId })),
  autopilotJobs: () => data<AutopilotJob[]>(api.get('/shorts/autopilot')),
  continueAutopilot: (projectId: string) => data<AutopilotJob>(api.post(`/shorts/autopilot/${projectId}/continue`)),
  /** A cena da virada (ADR 0039): clipId null = sem virada; trim e volume null = os do clipe. */
  setBeatPivot: (id: string, beatId: string, changes: { clipId?: string | null; trim?: ClipTrim | null; volume?: number | null }) =>
    data<ShortProject>(api.put(`/shorts/projects/${id}/beats/${beatId}/pivot`, changes)),
  /** Volume do efeito na cena (multiplica o do vídeo); null = normal. */
  setBeatSfxVolume: (id: string, beatId: string, volume: number | null) =>
    data<ShortProject>(api.put(`/shorts/projects/${id}/beats/${beatId}/sfx-volume`, { volume })),
  /** Busca na internet e coloca imagem em todas as cenas que precisam (sem gastar IA). */
  autoImages: (id: string) =>
    data<{ project: ShortProject; added: number; total: number; results: { beatId: string; ok: boolean; message: string }[] }>(
      api.post(`/shorts/projects/${id}/auto-images`, {}, { timeout: 300000 }),
    ),
  uploadAudio: (id: string, file: File) => {
    const form = new FormData()
    form.append('audio', file)
    return data<ShortProject>(api.post(`/shorts/projects/${id}/audio`, form, { headers: { 'Content-Type': 'multipart/form-data' } }))
  },

  /** Começa o render em MP4 com as props da prévia (ou devolve o MP4 que já bate com elas). */
  startRender: (id: string, props: Record<string, unknown>) => data<RenderJob>(api.post(`/shorts/projects/${id}/render`, { props })),
  getRender: (id: string, key?: string) => data<RenderJob | null>(api.get(`/shorts/projects/${id}/render`, { params: key ? { key } : {} })),
  publishInstagram: (id: string, caption: string) =>
    data<ShortProject>(api.post(`/shorts/projects/${id}/publish/instagram`, { caption }, { timeout: 600000 })),
  publishYouTube: (id: string, input: { title: string; description: string; privacy: YouTubePrivacy }) =>
    data<ShortProject>(api.post(`/shorts/projects/${id}/publish/youtube`, input, { timeout: 1200000 })),
  // Agendar no Instagram pelo publicador (ADR 0043). O publicador no Render pode levar ~1 min para acordar.
  listSchedules: () => data<ScheduleOverview>(api.get('/shorts/schedules', { timeout: 120000 })),
  scheduleInstagram: (id: string, input: { caption: string; scheduledFor: string }) =>
    data<ShortProject>(api.post(`/shorts/projects/${id}/schedule/instagram`, input, { timeout: 600000 })),
  updateSchedule: (id: string, input: { caption?: string; scheduledFor?: string }) =>
    data<ShortProject>(api.patch(`/shorts/projects/${id}/schedule/instagram`, input, { timeout: 120000 })),
  resendScheduledVideo: (id: string) =>
    data<ShortProject>(api.post(`/shorts/projects/${id}/schedule/instagram/video`, {}, { timeout: 600000 })),
  cancelSchedule: (id: string) =>
    data<ShortProject>(api.delete(`/shorts/projects/${id}/schedule/instagram`, { timeout: 120000 })),

  listCatchphrases: () => data<Catchphrase[]>(api.get('/catchphrases')),
  /** O clipe já vai com o vídeo; o montado e o "se inscreve" se completam depois. */
  createCatchphrase: (kind: CatchphraseKind, file?: File, role?: CatchphraseRole) => {
    const form = new FormData()
    form.append('kind', kind)
    if (role) form.append('role', role)
    if (file) form.append('file', file, file.name)
    return data<Catchphrase>(api.post('/catchphrases', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000 }))
  },
  updateCatchphrase: (id: string, changes: Partial<Catchphrase>) => data<Catchphrase>(api.put(`/catchphrases/${id}`, changes)),
  /** O vídeo (clipe), o áudio (montado) ou a foto (se inscreve). */
  replaceCatchphraseFile: (id: string, file: File) => {
    const form = new FormData()
    form.append('file', file, file.name)
    return data<Catchphrase>(api.post(`/catchphrases/${id}/file`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000 }))
  },
  catchphrasePhotoFromInstagram: (id: string) => data<Catchphrase>(api.post(`/catchphrases/${id}/photo/instagram`, {}, { timeout: 30000 })),
  deleteCatchphrase: (id: string) => api.delete(`/catchphrases/${id}`),
  /** A virada (ADR 0039): frases e rodízio. */
  pivotConfig: () => data<PivotConfig>(api.get('/catchphrases/virada')),
  updatePivotConfig: (changes: Partial<PivotConfig>) => data<PivotConfig>(api.put('/catchphrases/virada', changes)),
  /** 5 frases novas da IA, para o usuário escolher. */
  suggestPivotPhrases: () => data<{ phrases: string[] }>(api.post('/catchphrases/virada/suggest', {}, { timeout: 120000 })),

  youtubeStatus: () => data<YouTubeStatus>(api.get('/youtube/status')),
  youtubeAuthUrl: () => data<{ url: string }>(api.get('/youtube/auth-url')),
  youtubeDisconnect: () => api.delete('/youtube/account'),

  aiStatus: () => data<AiStatus>(api.get('/shorts/ai-status')),
  settings: () => data<AppSettings>(api.get('/shorts/settings')),
  updateSettings: (changes: Partial<AppSettings>) => data<AppSettings>(api.put('/shorts/settings', changes)),
  listStyles: () => data<ShortStyle[]>(api.get('/shorts/styles')),
  listTones: () => data<Tone[]>(api.get('/shorts/tones')),
  /** Tom embutido ou sem id: cria um novo (mudar um embutido gera uma cópia). */
  saveTone: (tone: Partial<Tone>) =>
    data<Tone>(!tone.id ? api.post('/shorts/tones', tone) : api.put(`/shorts/tones/${tone.id}`, tone)),
  deleteTone: (id: string) => api.delete(`/shorts/tones/${id}`),
  /** A IA sugere nome, resumo e instrução a partir da descrição; nada é salvo. */
  suggestTone: (description: string, example?: string) =>
    data<Pick<Tone, 'name' | 'summary' | 'guide'> & { ai: AiCredit }>(api.post('/shorts/tones/suggest', { description, example }, { timeout: 180000 })),
  saveStyle: (style: ShortStyle) =>
    data<ShortStyle>(style.builtIn || !style.id ? api.post('/shorts/styles', style) : api.put(`/shorts/styles/${style.id}`, style)),
  deleteStyle: (id: string) => api.delete(`/shorts/styles/${id}`),

  listImages: (q = '') => data<LibraryImage[]>(api.get('/library', { params: q ? { q } : {} })),
  /** background: responde sem esperar a IA catalogar (ela cataloga depois, no servidor). */
  uploadImages: (files: File[], background = false) => {
    const form = new FormData()
    if (background) form.append('background', 'true')
    files.forEach(f => form.append('images', f, f.name || 'colada.png'))
    return data<LibraryImage[]>(
      api.post('/library/upload', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000 }),
    )
  },
  /** Envia um episódio ou trecho; a divisão em cenas continua no servidor (acompanhe por listImages). */
  uploadVideo: (file: File, hint: string, onProgress?: (p: number) => void) => {
    const form = new FormData()
    form.append('hint', hint)
    form.append('video', file, file.name)
    return data<LibraryImage>(
      api.post('/library/upload-video', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 0,
        onUploadProgress: e => onProgress?.(e.total ? e.loaded / e.total : 0),
      }),
    )
  },
  reprocessVideo: (id: string) => data<LibraryImage>(api.post(`/library/${id}/reprocess`)),
  importImageUrl: (url: string, extra: { fallbackUrl?: string; name?: string; characters?: string[]; background?: boolean } = {}) =>
    data<LibraryImage>(api.post('/library/import-url', { url, ...extra }, { timeout: 120000 })),
  searchWebImages: (q: string, opts: { characters?: string[]; tags?: string[]; context?: string; page?: number; projectId?: string } = {}) =>
    data<WebSearchResult>(
      api.get('/library/web-search', {
        params: {
          q,
          // sem a lista, o servidor tira os nomes do texto; lista vazia = a cena não tem ninguém (ADR 0024)
          characters: opts.characters?.join(','),
          tags: (opts.tags ?? []).join(','),
          context: opts.context ?? '',
          page: opts.page ?? 1,
          projectId: opts.projectId ?? '',
        },
        timeout: 45000,
      }),
    ),
  updateImage: (id: string, changes: Partial<LibraryImage>) => data<LibraryImage>(api.put(`/library/${id}`, changes)),
  recatalogImage: (id: string) => data<LibraryImage>(api.post(`/library/${id}/recatalog`)),
  deleteImage: (id: string) => api.delete(`/library/${id}`),

  listSounds: (kind?: SoundKind) => data<SoundItem[]>(api.get('/sounds', { params: kind ? { kind } : {} })),
  uploadSounds: (files: File[], kind: SoundKind) => {
    const form = new FormData()
    form.append('kind', kind)
    files.forEach(f => form.append('sounds', f, f.name))
    return data<SoundItem[]>(api.post('/sounds/upload', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000 }))
  },
  importSoundUrl: (url: string, kind: SoundKind) =>
    data<SoundItem>(api.post('/sounds/import-url', { url, kind }, { timeout: 240000 })),
  updateSound: (id: string, changes: Partial<SoundItem>) => data<SoundItem>(api.put(`/sounds/${id}`, changes)),
  deleteSound: (id: string) => api.delete(`/sounds/${id}`),
}

/** Link de download do MP4 renderizado. */
export const videoDownloadUrl = (projectId: string, key: string) => `/api/shorts/projects/${projectId}/video?v=${key}`

/** clipe = vídeo pronto com o som; montado = imagem/cena + áudio + texto; inscreva = foto, nome, frase e botão (ADR 0016). */
export type CatchphraseKind = 'clipe' | 'montado' | 'inscreva'

// Personalização dos bordões (ADR 0032)
export type ButtonStyle = 'youtube' | 'instagram' | 'tiktok' | 'canal'
export type Entrance = 'pulo' | 'deslizar' | 'zoom' | 'tremida'
export type ClickStyle = 'cursor' | 'dedo' | 'pulsar' | 'nenhum'
export type SubscribePart = 'foto' | 'nome' | 'frase' | 'botao'
export type TextAnim = 'pulo' | 'digitando' | 'tremer'
export type TextPosition = 'cima' | 'meio' | 'baixo'

/** Bordão: o que abre ou fecha o vídeo. */
export interface Catchphrase {
  id: string
  name: string
  kind: CatchphraseKind
  /** clipe: o vídeo; montado e inscreva: o áudio */
  file?: string
  /** em segundos: do vídeo, do áudio, ou escolhida (2 a 6 s) sem áudio */
  duration: number
  /** a música do vídeo continua por baixo; sem o campo, só quando o bordão não tem som próprio */
  music?: boolean
  /** montado: imagem ou cena da biblioteca no fundo */
  imageId?: string
  /** montado: texto na tela; inscreva: a frase */
  text?: string
  channelName?: string
  button?: string
  /** o texto depois do clique; vazio, o app adivinha (afterButtonText) */
  afterButton?: string
  buttonStyle?: ButtonStyle
  entrance?: Entrance
  click?: ClickStyle
  /** uma parte com false fica escondida */
  show?: Partial<Record<SubscribePart, boolean>>
  textAnim?: TextAnim
  textPosition?: TextPosition
  photoFile?: string
  defaultIntro?: boolean
  defaultOutro?: boolean
  /** onde entra (ADR 0039); sem o campo, vem da marcação de padrão (catchphraseRole) */
  role?: CatchphraseRole
  /** só no clipe do meio: o trecho que entra; sem o campo, o clipe inteiro (até WHOLE_CLIP_SECONDS) */
  trim?: ClipTrim
  /** só no clipe do meio: o som dele por baixo da voz (0 a 1; sem o campo, 0,2) */
  volume?: number
  /** só no clipe do meio: false tira do rodízio */
  inRotation?: boolean
  createdAt: string
}

/** abertura = antes da voz; meio = a virada do roteiro, com a voz por cima; final = depois da última cena (ADR 0039). */
export type CatchphraseRole = 'abertura' | 'meio' | 'final'

/** Um trecho de um clipe, em segundos. */
export interface ClipTrim {
  start: number
  duration: number
}

/** O mesmo cálculo do servidor (pivot.ts): bordões de antes do ADR 0039 vêm da marcação de padrão. */
export function catchphraseRole(c: Pick<Catchphrase, 'role' | 'defaultIntro' | 'defaultOutro' | 'kind'>): CatchphraseRole {
  if (c.role) return c.role
  if (c.defaultIntro) return 'abertura'
  return c.defaultOutro || c.kind === 'inscreva' ? 'final' : 'abertura'
}

/** Volume do clipe do meio por baixo da voz, quando ninguém escolheu. */
export const DEFAULT_PIVOT_VOLUME = 0.2
/** Clipe até este tamanho entra inteiro, sem recorte; maior, o usuário escolhe o trecho (ADR 0039, adendo). */
export const WHOLE_CLIP_SECONDS = 3
/** Trecho mais curto que o recorte deixa escolher; o mais longo é o clipe inteiro. */
export const MIN_TRIM_SECONDS = 1

/** O trecho do clipe do meio que entra: o do vídeo, o do clipe, ou o clipe inteiro. */
export const pivotTrim = (c: Pick<Catchphrase, 'trim' | 'duration'>, scene?: Pick<PivotScene, 'trim'>): ClipTrim =>
  scene?.trim ?? c.trim ?? { start: 0, duration: Math.min(c.duration, WHOLE_CLIP_SECONDS) }

/** Como os clipes do meio giram (ADR 0039). */
export type PivotOrder = 'descanso' | 'aleatorio' | 'sequencia'

/** A virada: as frases do usuário e o rodízio dos clipes. */
export interface PivotConfig {
  id: 'config'
  enabled: boolean
  phrases: string[]
  order: PivotOrder
  /** "descanso": um clipe não volta antes de N vídeos */
  rest: number
}

export const CATCHPHRASE_KIND_LABEL: Record<CatchphraseKind, string> = { clipe: 'Clipe pronto', montado: 'Montado', inscreva: 'Se inscreve' }

/** O bordão tem som próprio (o clipe sempre; o montado e o "se inscreve" quando têm áudio). */
export const catchphraseHasSound = (c: Pick<Catchphrase, 'kind' | 'file'>) => c.kind === 'clipe' || !!c.file

/** Os modelos do botão (ADR 0032): um clique preenche o texto, o depois do clique e as cores. */
export const BUTTON_PRESETS: Record<ButtonStyle, { label: string; button: string; afterButton: string }> = {
  youtube: { label: 'YouTube', button: 'INSCREVA-SE', afterButton: 'INSCRITO' },
  instagram: { label: 'Instagram', button: 'SEGUIR', afterButton: 'SEGUINDO' },
  tiktok: { label: 'TikTok', button: 'SEGUIR', afterButton: 'SEGUINDO' },
  canal: { label: 'Canal', button: 'SE INSCREVE', afterButton: 'VALEU!' },
}

/** O texto do botão depois do clique: o escolhido, ou um palpite pelo texto do botão ("SIGA-ME" → "SEGUINDO"). */
export function afterButtonText(button: string, after?: string) {
  if (after?.trim()) return after.trim()
  const b = button.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (/inscrev/.test(b)) return 'INSCRITO'
  if (/segu|sig[ao]|follow/.test(b)) return 'SEGUINDO'
  if (/curt|like/.test(b)) return 'CURTIDO'
  if (/ativ|sino|notific/.test(b)) return 'ATIVADO'
  return 'FEITO ✓'
}

export const catchphraseFileUrl = (file?: string) => (file ? `/api/catchphrases/files/${file}` : undefined)

export interface RenderJob {
  key: string
  stage: 'bundle' | 'render' | 'done' | 'error'
  /** 0 a 1 */
  progress: number
  error?: string
}

export type YouTubePrivacy = 'public' | 'unlisted' | 'private'

export interface YouTubeStatus {
  configured: boolean
  account: {
    channelId: string
    channelTitle: string
    thumbnail?: string
    connectedAt: string
    /** Conectado antes das métricas (ADR 0021): falta a permissão de ler retenção e compartilhamentos. */
    needsReconnect?: boolean
  } | null
}

export interface AiStatus {
  mode: string
  gemini: { configured: boolean; model: string; pausedUntil: string | null }
  claude: { configured: boolean; model: string }
  claudeCode: { enabled: boolean; model: string }
}


export const PACE_LABEL: Record<Pace, string> = { calmo: 'Calmo', normal: 'Normal', rapido: 'Rápido', frenetico: 'Frenético' }
export const EFFECTS_LABEL: Record<EffectsLevel, string> = { poucos: 'Poucos', medida: 'Na medida', muitos: 'Muitos' }
export const CAPTION_LABEL: Record<CaptionMode, string> = { completa: 'Completa', palavra: 'Palavra por palavra', sem: 'Desligada' }
export const CAPTION_SIZE_LABEL: Record<CaptionSize, string> = { pequena: 'Pequena', media: 'Média', grande: 'Grande' }
export const CAPTION_ANIM_LABEL: Record<CaptionAnim, string> = { destaque: 'Destaque', pop: 'Pop', salto: 'Salto', placa: 'Plaquinha' }
export const MUSIC_LABEL: Record<MusicMood, string> = { tensa: 'Tensa', animada: 'Animada', calma: 'Calma', sem: 'Sem música' }
export const IMAGE_TYPE_LABEL: Record<ImageType, string> = { manga: 'Mangá', anime: 'Anime', fanart: 'Fanart', 'tanto-faz': 'Tanto faz' }

/** Um agendamento no Instagram, como o backend o conhece (ADR 0043). */
export interface ScheduledPost {
  id: string
  scheduledFor: string
  caption: string
  /** pendente com `error` = vai tentar de novo sozinho */
  status: 'pendente' | 'publicando' | 'falhou'
  error?: string
  /** a `render.key` do MP4 enviado */
  renderKey: string
  syncedAt: string
}

/** A lista de agendados e o estado do publicador. */
export interface ScheduleOverview {
  /** PUBLISHER_URL e PUBLISHER_SECRET preenchidos no backend */
  configured: boolean
  /** o publicador respondeu na sincronização */
  online: boolean
  error: string | null
  items: { projectId: string; title: string; scheduled: ScheduledPost; videoChanged: boolean }[]
}

/** O MP4 do projeto mudou depois de agendar: o agendado é a versão antiga. */
export const scheduledVideoChanged = (p: Pick<ShortProject, 'render' | 'scheduled'>) =>
  !!p.scheduled && !!p.render && p.render.key !== p.scheduled.renderKey

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  roteiro: 'Roteiro',
  revisao: 'Em revisão',
  salvo: 'Salvo',
  agendado: 'Agendado',
  publicado: 'Publicado',
}

/** Batidas que ainda precisam de uma imagem escolhida pelo usuário. */
/** Preferências do app inteiro (tela Configurações). */
export interface AppSettings {
  /** Imagens sugestivas nas sugestões da web: Bing moderado e Danbooru "sensível". Desligado por padrão. */
  suggestiveImages: boolean
}

// a cena do quadro da tier list não tem imagem: o quadro é desenhado no vídeo (ADR 0036); nem a virada com clipe (ADR 0039)
export const beatsNeedingImage = (p: ShortProject) => p.beats.filter(b => !b.locked && !b.tier && !hasPivotClip(b) && b.imageStatus !== 'match')

/** Texto e cor do status de um projeto nas listas. */
export function projectStatus(p: ShortProject) {
  const pending = beatsNeedingImage(p).length
  // criado sozinho (ADR 0026): enquanto cria, ou parado esperando "Continuar"
  if (p.autopilot?.error) return { text: '🤖 Parou no meio · continuar', cls: 'c-danger' }
  if (p.autopilot && p.autopilot.stage !== 'pronto') return { text: '🤖 Criando…', cls: 'c-warning' }
  if (p.autopilot && !p.audioFile && p.status === 'revisao') return { text: '🤖 Falta gravar a voz', cls: 'c-warning' }
  if (p.status === 'revisao' && pending) return { text: `${pending} ${pending === 1 ? 'cena precisa' : 'cenas precisam'} de imagem`, cls: 'c-danger' }
  if (p.status === 'revisao') return { text: 'Pronto para revisar', cls: 'c-success' }
  if (p.status === 'roteiro') return { text: p.audioFile ? 'Pronto para montar' : 'Roteiro · falta a voz', cls: 'c-warning' }
  if (p.status === 'salvo') return { text: 'Salvo · publicar depois', cls: 'c-accent' }
  return { text: STATUS_LABEL[p.status], cls: p.status === 'publicado' ? 'c-success' : 'c-scheduled' }
}

/** Para onde levar o usuário ao abrir um projeto. */
export const projectHome = (p: ShortProject) =>
  // o criado sozinho já vem montado, mas a voz se grava na tela do roteiro
  p.status === 'roteiro' || (p.autopilot?.stage === 'pronto' && !p.audioFile) ? `/projeto/${p.id}/roteiro` : `/projeto/${p.id}`

/** Cor estável a partir de um texto (capas de projeto sem imagem). */
export function hueOf(text: string) {
  let h = 0
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) % 360
  return h
}

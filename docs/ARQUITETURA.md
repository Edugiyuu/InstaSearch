# Arquitetura: como o InstaSearch funciona por dentro

Para quem quer entender ou mexer no código. O uso de cada tela está em [USO.md](USO.md); as regras de código, no [CONTRIBUTING.md](../CONTRIBUTING.md).

## O mapa geral

![O mapa geral do sistema](diagramas/04-mapa-geral.svg)

| Peça | Tecnologia | Por quê |
|---|---|---|
| Frontend | React 18, Vite, TypeScript, CSS puro | A mesma linguagem do vídeo (Remotion também é React) |
| Backend | Node.js, Express, TypeScript | Simples, uma linguagem só no projeto inteiro |
| Dados | Arquivos JSON, um por item ([ADR 0002](decisions/0002-armazenamento-em-json.md)) | Zero configuração; troca para SQLite quando crescer |
| Vídeo | [Remotion](https://www.remotion.dev/) ([ADR 0009](decisions/0009-remotion-para-composicao.md)) | O vídeo é um componente React: a prévia ao vivo e o MP4 saem do **mesmo código** |
| Transcrição | whisper.cpp local ([ADR 0018](decisions/0018-legenda-sincronizada-com-a-voz.md)) | Grátis e privado; dá o tempo de cada palavra |
| IA | Gemini, com reserva no Claude Sonnet 5.5 ([ADR 0004](decisions/0004-gemini-com-reserva-automatica.md), [0008](decisions/0008-claude-sonnet-como-reserva.md)) | Gemini é grátis; o Claude cobre quando a cota acaba |
| Publicação | Instagram Graph API + Cloudinary ([ADR 0003](decisions/0003-cloudinary-para-url-publica.md)), YouTube Data API | O Instagram só aceita vídeo por URL pública, e o Cloudinary dá essa URL de graça |

## As camadas do código

Cada lado tem um caminho fixo. Saber o caminho é saber onde procurar qualquer coisa:

![As camadas do código](diagramas/05-camadas-do-codigo.svg)

- O **controller** fica fino: só tira os dados do pedido, chama o service e devolve `{ "success": true, "data": … }`. Erros são `AppError(mensagem, status, código)`, que o `errorHandler` transforma em `{ "success": false, "error": { code, message } }`.
- Serviço externo (IA, busca, Instagram) **nunca** é chamado direto do controller: passa por um service (*provider*), para poder ser trocado.
- Algumas páginas maiores, como a Revisão, chamam o `api/shorts.ts` direto, sem hook.

Exemplo real, do clique à prévia, quando você pede um ajuste:

![Um pedido de ajuste, do clique à prévia](diagramas/06-pedido-de-ajuste.svg)

## O projeto e as cenas (o modelo de dados)

Tudo de um vídeo fica num arquivo só: `backend/data/short_projects/<id>.json`. O tipo está em [`backend/src/services/shorts/types.ts`](../backend/src/services/shorts/types.ts) e é espelhado no frontend em [`frontend/src/api/shorts.ts`](../frontend/src/api/shorts.ts).

![O modelo de dados do projeto](diagramas/07-modelo-de-dados.svg)

- **Beat** é uma **cena**: um trecho da fala (`say`), a legenda curta (`text`), o que a imagem precisa mostrar (`query`), os personagens, o tipo (`full` ou `evidence`, a "prova"), o efeito (seta, X, círculo), a imagem escolhida e se ela bateu (`match`, `similar`, `missing`).
- Os campos `…Locked` e `framing` guardam o que **você** escolheu à mão; a montagem e o chat respeitam.
- `chosen` guarda os **efeitos** que você escolheu na cena (movimento, transição, foco do zoom e destaque), por cima dos da IA, que continuam guardados para o "Automático". O vídeo usa `chosen ?? valor da IA` (`effectiveBeat`, igual no servidor e no frontend); o chat vê esse valor e só troca uma escolha quando o pedido cita a cena e fala do efeito (`protectChosen`, [ADR 0037](decisions/0037-efeitos-da-cena-na-frente-e-chat-secundario.md)). `transition` é como a cena entra; sem valor, o ritmo decide.
- `status` segue a vida do vídeo: `roteiro` → `revisao` → `salvo` / `agendado` → `publicado`.

## A IA: quem responde

Todo pedido de IA do fluxo de Shorts passa por um único arquivo, [`llm.ts`](../backend/src/services/shorts/llm.ts). Ele tenta um provedor de cada vez:

![A fila de IAs](diagramas/08-fila-de-ias.svg)

Quando o Gemini responde *429* (cota), o app lê o horário em que a cota volta e o deixa de lado até lá, sem gastar tentativas. `LLM_PROVIDER` no `.env` força um provedor só.

| Onde a IA trabalha | Entra → sai |
|---|---|
| Roteiro | tema + estilo + tom → título, narração e cenas (pesquisa na web antes) |
| Peça um ajuste | cenas + pedido → cenas novas + resposta |
| Escolher imagens | cena + miniaturas da web → a que mostra o personagem certo, ou nenhuma (visão) |
| Catalogar | imagem (em segundo plano) ou som → personagens, etiquetas, áreas de zoom |
| Legenda do post | título + narração → legenda + hashtags |
| Ideias | métricas + comentários + web → 6 ideias com provas |

Gasto típico por vídeo: 1 chamada no roteiro, umas 4 para escolher imagens, 1 por ajuste.

## Montagem e imagens

![Como a montagem escolhe as imagens](diagramas/09-montagem-e-imagens.svg)

A regra é a do [ADR 0020](decisions/0020-imagens-especificas-memes-e-zoom.md): **o personagem é obrigatório, a ação é preferência**. Melhor uma cena vazia, que você vê, do que uma imagem errada, que passa. E a imagem tem que ser **do assunto do vídeo** ([ADR 0024](decisions/0024-imagens-do-assunto-do-video.md)): o roteiro anota a obra (`subject`), toda busca a leva, e as duas IAs que escolhem recusam imagem de outra obra, menos o meme de reação.

A IA de visão olha **6 sugestões por cena: 3 da web e 3 fanarts do Danbooru** (as mais votadas do personagem), intercaladas (`pickCandidates` em `imageSearch.ts`). Sem essas vagas, o Google e o Bing enchiam as primeiras posições e a fanart nunca chegava a ela. Entre as que mostram o personagem certo, ela prefere arte bem desenhada a um print borrado; o print do anime vale mais quando a fala cita um momento de um episódio. Ela também prefere a imagem mais chamativa (expressão intensa, ação, close dramático) e, com **Imagens sugestivas** ligada, a versão mais ousada de uma personagem, sem nudez.

As imagens vêm **só da web** ([ADR 0022](decisions/0022-imagens-da-web-e-controles-da-cena.md)): a montagem tira as que ela mesma pôs antes e busca de novo, e o chat busca as das cenas novas ou mudadas. Só a imagem que você escolheu fica travada. O arquivo baixado continua em `data/library/`, porque a prévia e o render precisam dele, mas não é oferecido a outro vídeo.

Cada imagem vira três arquivos (`imageVariants.ts`): a **original**, como veio, guardada em `original` e sem uso hoje; a **versão do vídeo** (`file`), reduzida até cobrir 1728×3072 (1080×1920 com o zoom máximo de 1,6×), que o player, o render e a catalogação usam; e a **miniatura** (`thumb`, 360 px de largura), para capas e grades. Sai em JPEG, ou em PNG se a imagem tem transparência de verdade (um recorte, um logo). GIF fica como está. As imagens antigas foram convertidas com `npm --prefix backend run migrate:images`, que pode rodar de novo sem refazer as convertidas.

Antes das imagens, a montagem resolve a **virada** ([ADR 0039](decisions/0039-bordao-do-meio.md), `pivot.ts`): o roteiro escreveu uma das frases do usuário no fim do gancho (`generateScript` recebe a frase da vez, `markPivot` marca a batida que a fala como foi escrita, ou nenhuma), e a montagem põe nela um clipe do meio pelo rodízio (`pickPivotClip`, lendo dos projetos o que cada vídeo usou). A cena com clipe não busca imagem. Na composição, o clipe toca no volume dele por baixo da voz; se a fala for mais longa, o trecho repete (`<Loop>`). Se o trecho for mais longo que a frase, `buildTimeline` estica a cena até o fim dele e devolve `voicePause`: a narração entra em dois pedaços (`trimAfter` e `trimBefore` do `<Audio>`), com o silêncio entre eles, e as cenas seguintes andam junto.

Depois das imagens, a montagem põe os **efeitos sonoros** (pelo tipo de efeito e pelo nome do arquivo) e a **música** (pelo clima do estilo).

## Voz, legenda e cortes no tempo certo

![Voz, legenda e cortes no tempo certo](diagramas/10-voz-e-legenda.svg)

O texto da legenda continua o do roteiro: se o Whisper ouvir "Sucuna", a tela ainda escreve "Sukuna". Na primeira vez, o app baixa o Whisper e o modelo `small` (~490 MB) para `backend/tools/whisper/`.

A transcrição também mede os **silêncios** do áudio (ffmpeg `silencedetect`, guardados em `transcript.silences`): é onde a voz pode ser cortada sem partir uma palavra, usado na pausa da virada ([ADR 0041](decisions/0041-corte-da-voz-no-silencio-real.md)). O relógio do Whisper não serve para isso — ele marca o fim da palavra tarde e o começo da próxima mais tarde ainda.

## Prévia e MP4 saem do mesmo código

![Prévia e MP4 do mesmo código](diagramas/11-previa-e-mp4.svg)

O render roda num **processo separado**, com o código do frontend ([ADR 0012](decisions/0012-render-em-processo-separado.md)): assim não existem duas cópias do vídeo para manter iguais. Um *hash* das props diz se o MP4 guardado ainda é o vídeo atual.

## Publicar

![Como a publicação funciona](diagramas/12-publicar.svg)

O **agendador** (Calendário) roda dentro do backend e confere a cada 1 minuto se há post para publicar. Ele **só publica com o backend ligado** no horário; se o PC estiver desligado, publica quando o backend subir de novo.

### O publicador (agendar com o PC desligado)

Para não depender do PC, existe um segundo serviço, em `publisher/`, que roda no Render ([ADR 0043](decisions/0043-agendamento-no-instagram-com-publicador-no-render.md)). Na tela, o card do Instagram no modal Publicar (`components/InstagramPublishCard.tsx`) agenda e mostra o estado; perto da hora, ele confere a cada 5 s. O agendador antigo (acima) ainda existe e sai na etapa 4.

- **A fila** é uma tabela num Postgres (Supabase). Cada agendamento passa por `pendente` → `publicando` → `publicado` (ou `falhou`, ou `cancelado`).
- **O laço** confere a fila a cada minuto e ao ligar. Para cada vencido: cria o container no Instagram com a URL do Cloudinary, espera o processamento, publica e apaga o vídeo do Cloudinary.
- **Nunca publicar duas vezes:** o item é pego com um `UPDATE … WHERE status = 'pendente'` (só um processo consegue), o id do container é gravado antes de publicar, e toda nova tentativa consulta esse container primeiro. Se ele já consta como publicado, o publicador só grava o resultado.
- **Erros:** rede fora ou Instagram fora do ar são tentados de novo, até 3 vezes. Token vencido ou vídeo recusado viram `falhou` na hora, com o motivo.
- **O token** do Instagram é um só, enviado pelo PC, e fica cifrado no banco.

| Rota | Para quê |
|---|---|
| `GET /health` | Sem senha: diz se o laço está vivo (é o endereço do UptimeRobot) |
| `PUT /account` · `GET /account` | O PC envia o token atual; a leitura nunca devolve o token |
| `POST /schedules` · `GET /schedules` · `GET /schedules/:id` | Agendar e consultar |
| `PATCH /schedules/:id` | Mudar a hora, a legenda ou o vídeo; também é como se tenta de novo um que falhou |
| `DELETE /schedules/:id` | Cancelar (apaga o vídeo do Cloudinary) |

**O lado do PC** (`services/shorts/schedule.ts`, com o cliente em `services/publisher/`):

- **Agendar:** envia o token atual, sobe o MP4 para o Cloudinary (pasta `instasearch-agendados`) e cria o agendamento. O projeto guarda uma cópia em `scheduled` e passa a `agendado`. Se o publicador responder com erro, o vídeo sai do Cloudinary; se não responder, fica, porque talvez o agendamento tenha sido criado.
- **Sincronizar:** ao ligar o backend e a cada 5 minutos, o PC lê a fila e aplica nos projetos: publicado vira `publicado` com o link, falhou mostra o motivo, cancelado solta o projeto. Um agendamento do projeto que o PC não conhecia (a resposta do "agendar" se perdeu) é adotado. A decisão fica numa função pura, `reconcile`, que os testes conferem.
- **O token** vai ao publicador ao ligar o backend, ao conectar a conta, ao renovar o token e a cada agendamento (`services/publisher/account.ts`).
- **Vídeo renderizado de novo depois de agendar:** o agendamento continua com o MP4 enviado; a lista mostra `videoChanged` e há uma rota para reenviar o atual. Nada é trocado sem pedir.
- **Publicar agora** um vídeo agendado é recusado (viraria dois posts): muda-se a hora do agendamento para agora.

| Rota do backend | Para quê |
|---|---|
| `GET /api/shorts/schedules` | Sincroniza e devolve os agendamentos, se o publicador está configurado e no ar |
| `POST /api/shorts/projects/:id/schedule/instagram` | Agendar (`caption`, `scheduledFor`) |
| `PATCH /api/shorts/projects/:id/schedule/instagram` | Mudar a hora ou a legenda; tentar de novo um que falhou |
| `POST /api/shorts/projects/:id/schedule/instagram/video` | Trocar pelo MP4 atual |
| `DELETE /api/shorts/projects/:id/schedule/instagram` | Cancelar |

## Ideias: o ciclo de aprendizado

![O ciclo das Ideias](diagramas/13-ciclo-das-ideias.svg)

Comparar com a **sua mediana na mesma idade** evita a armadilha de comparar um vídeo de 2 dias com um de 2 meses. Com menos de 10 vídeos medidos, a tela avisa que ainda é cedo para tirar padrão.

## Onde ficam os dados

Tudo em `backend/data/`, que está no `.gitignore`. **Backup = copiar essa pasta.**

```
backend/data/
├── short_projects/      um JSON por vídeo  (+ audio/ narrações, renders/ MP4)
├── library/             imagens e vídeos  (+ files/)
├── sounds/              efeitos sonoros e músicas  (+ files/)
├── bordoes/  tones/  styles/      o que você cria na Biblioteca e em Estilos
├── ideas/  metrics/     banco de ideias e fotos das métricas
├── instagram_accounts/  youtube/  contas conectadas ⚠️ tokens em texto puro
└── posts/  videos/ …    agendamentos e as telas antigas
```

## Mapa das pastas do código

```
backend/src/
├── routes/api.ts              todas as URLs da API
├── controllers/               um por área: shorts, ideas, insights, youtube, instagram…
├── services/
│   ├── shorts/                o fluxo tema → Short
│   │   ├── llm.ts             a fila de IAs (Gemini → Claude)
│   │   ├── shortsAI.ts        os prompts: roteiro, revisão do roteiro, ajuste, escolher imagens da web (visão) e catalogar
│   │   ├── projects.ts        criar, montar, ajustar, desfazer, transcrever
│   │   ├── autopilot.ts       criar sozinho: a fila ideia → roteiro → montagem → imagens (ADR 0026)
│   │   ├── scriptReview.ts    a revisão do roteiro pelas IAs: escreve, revisa e reescreve até 2 vezes (ADR 0034)
│   │   ├── formats.ts         os formatos de vídeo e a tier list em série: estrutura, quadro, fileira (ADR 0036); a curiosidade com fonte (ADR 0042)
│   │   ├── catchphrases.ts · pivot.ts   bordões; a virada: frases, a cena marcada e o rodízio dos clipes do meio (ADR 0039)
│   │   ├── library.ts         arquivos baixados e sons de cada cena
│   │   ├── imageSearch.ts     busca na web (Bing, Danbooru, AniList, Serper)
│   │   ├── sceneEdits.ts      o chat só mexe nas cenas citadas
│   │   ├── effects.ts         os efeitos escolhidos na cena e o que o chat pode trocar (ADR 0037)
│   │   ├── transcription.ts   Whisper local
│   │   ├── render.ts · publish.ts   MP4, Instagram e YouTube
│   │   ├── schedule.ts        agendar no Instagram pelo publicador e sincronizar (ADR 0043)
│   │   └── types.ts           ShortProject, Beat… (o modelo de dados)
│   ├── publisher/             o cliente do publicador e o envio do token (ADR 0043)
│   ├── insights/              coleta e comparação das métricas
│   ├── ideas/                 brainstorm, banco de ideias, o debate das IAs (debate.ts, ADR 0027; rodadas e veto, ADR 0030) e a variedade dos temas (variety.ts, ADR 0028; a volta de quem deu views, ADR 0033; a comparação e a dupla, ADR 0042)
│   └── storage/               FileStorage: um JSON por item
└── middleware/errorHandler.ts AppError + asyncHandler

publisher/src/                 o publicador: serviço à parte, no Render (ADR 0043)
├── index.ts · app.ts          liga o banco, o servidor e o laço de 1 minuto
├── routes/ · controllers/     as rotas e a tradução HTTP ↔ service
├── services/
│   ├── schedules.ts           as regras da fila: agendar, mudar, cancelar
│   └── publisher.ts           o laço que publica sem duplicar
├── storage/store.ts           a fila e a conta no Postgres
├── providers/                 Instagram (Graph API) e Cloudinary
└── crypto.ts                  o token cifrado

frontend/src/
├── pages/                     uma por tela
├── hooks/                     estado das telas (loading, error)
├── api/                       chamadas ao backend, com os tipos
├── video/                     a composição Remotion (prévia e MP4); TierListScene.tsx desenha o quadro da tier list (ADR 0036)
├── components/                menu, modal de publicar, pop-ups da cena…
└── styles/                    tokens de cor (index.css) e componentes (ui.css)
```

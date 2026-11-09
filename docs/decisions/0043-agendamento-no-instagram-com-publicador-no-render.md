# 0043 — Agendamento no Instagram com um publicador no Render

**Status:** Aceita · **Data:** 2026-11-09

## Contexto

Hoje o vídeo pronto só pode ser publicado na hora, pelo modal Publicar ([`publish.ts`](../../backend/src/services/shorts/publish.ts)): o MP4 sobe para o Cloudinary, o Instagram baixa de lá e o arquivo é apagado. A etapa 6 do redesign ([ADR 0038](0038-redesign-linha-de-producao.md)), com a coluna **Agendado** do Painel, ficou adiada por falta de um agendamento de verdade. O YouTube fica de fora por enquanto, porque ainda não existe o canal.

Restrições:

- **A Graph API do Instagram não agenda.** Ela só publica na hora: cria o container com a URL do vídeo, espera o processamento e chama `media_publish`. Quem agenda é o nosso app, e na hora marcada algum processo nosso precisa estar ligado.
- **O Instagram só baixa o vídeo por URL pública**, e o container que não é publicado expira em 24 horas. Por isso o vídeo precisa estar num lugar sempre acessível até a hora da publicação.
- **O PC não fica ligado o tempo todo.** O usuário não quer depender dele na hora da postagem.
- **Já existe um agendador antigo** ([`schedulerService.ts`](../../backend/src/services/schedulerService.ts)). Ele roda dentro do backend local, publica "posts" sem ligação com os projetos de Short e só sobe o vídeo para o Cloudinary na hora de publicar. Ou seja, depende do PC ligado.

## Decisão

Separar **quem prepara** de **quem publica**:

1. **PC (backend local), ao agendar:** renderiza o MP4, sobe para o Cloudinary (como hoje, mas **sem apagar**) e envia ao publicador `{ url do vídeo, public_id, legenda, horário, id do projeto }`.
2. **Publicador no Render (plano grátis):** um serviço Node pequeno, separado do backend, que a cada minuto confere a fila. Na hora marcada, ele cria o container com a URL do Cloudinary, espera o status `FINISHED`, chama `media_publish`, apaga o vídeo do Cloudinary e grava o resultado (`publicado` com o id da mídia, ou `falhou` com o erro).
3. **UptimeRobot:** um ping a cada 5 minutos numa rota `/health` do publicador, para o Render grátis não dormir.
4. **O app mostra o estado real:** a coluna Agendado lê a fila do publicador. Cada item mostra `pendente`, `publicado` ou `falhou`, e é possível cancelar ou publicar agora. Se o publicador não responde, o app diz isso, sem fingir que está tudo agendado ([ADR 0011](0011-editor-automatico.md)).

Detalhes:

- **A fila não fica no disco do Render**, porque o plano grátis apaga os arquivos a cada deploy ou reinício. Ela fica num lugar persistente. A escolha entre um banco grátis (Supabase/Neon) e um JSON no próprio Cloudinary fica para a implementação. A preferência é o Cloudinary, para não somar outro serviço.
- **Segredos:** o token do Instagram e as chaves do Cloudinary passam a existir também nas variáveis de ambiente do Render. O PC fala com o publicador por uma chave compartilhada (`PUBLISHER_SECRET`) num cabeçalho.
- **Token:** o publicador usa o token que o PC envia junto com cada agendamento. A renovação continua no PC. Se o token vencer antes da hora, o item fica `falhou` com o motivo.
- **O agendador antigo sai** quando este entrar no ar, com o `schedulerController` e as rotas dele.

## Alternativas consideradas

- **Agendador só no backend local** (timer no PC): simples, sem custo e 100% *self-hosted*. Não foi escolhido porque o PC precisa estar ligado na hora, e o usuário não quer isso.
- **Disco no PC e o Render só dá o "publicar"** (o container é criado ao agendar e o Render chama `media_publish` depois): nenhum vídeo fica na nuvem, mas o container expira em 24 horas, então só daria para agendar até um dia antes.
- **O backend inteiro num servidor 24 h** (VPS ou Render pago): posta sempre na hora, mas o render do Remotion precisa de mais memória que o plano grátis (512 MB) e passa a custar dinheiro ou manutenção.
- **Job agendado no GitHub Actions** no lugar do Render: grátis e sem truque de ping, mas o cron do Actions atrasa minutos (às vezes muito) em horário de pico e roda no máximo a cada 5 minutos.

## Consequências

- **Ganhamos:** agendar com qualquer antecedência, com o PC desligado na hora da postagem. A coluna Agendado do Painel passa a ter dados reais. O disco e o render continuam no PC.
- **Perdemos / custa:** o projeto deixa de ser 100% *self-hosted*. O token do Instagram sai do PC, e há mais três peças para manter (Render, UptimeRobot, a fila persistente). O ping do UptimeRobot é uma brecha do plano grátis do Render: se ela fechar, o publicador dorme e os posts atrasam até alguém acessá-lo. O Cloudinary grátis (25 créditos/mês, 100 MB por vídeo) limita quantos vídeos ficam esperando ao mesmo tempo.
- **Revisar quando:** o Render grátis mudar as regras de inatividade, a cota do Cloudinary apertar, ou entrar o YouTube (que agenda sozinho com `publishAt` e não precisa do publicador).

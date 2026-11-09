# Decisões (ADRs)

Cada arquivo aqui é um **ADR** (*Architecture Decision Record*, Registro de Decisão de Arquitetura): o **porquê** de uma decisão importante, o que mais foi considerado e o que ela custa. O código mostra *o que* foi feito; os ADRs guardam *por que* e *para quê*.

## Quando escrever um ADR

Escreva um ADR quando a decisão:

- escolhe uma biblioteca, serviço ou provedor (ex.: Remotion, Gemini, Cloudinary);
- muda a estrutura do código ou o formato dos dados;
- define uma regra de produto ou de processo que vale para o projeto todo;
- seria difícil ou cara de desfazer depois.

Mudanças menores não precisam de ADR: o porquê vai na descrição do PR ou no corpo da mensagem de commit.

## Como escrever

1. Copie [`template.md`](template.md) para `NNNN-titulo-curto.md`, com o próximo número.
2. Preencha Contexto, Decisão, Alternativas e Consequências. Seja curto: meia página basta.
3. Adicione uma linha na tabela abaixo.
4. Faça o commit junto com a mudança que a decisão gerou (ou antes dela).

**Um ADR nunca é apagado.** Se a decisão mudar, crie um ADR novo e mude o status do antigo para `Substituída por [NNNN](NNNN-...md)`. Assim o histórico do porquê fica completo.

Status possíveis: `Proposta` · `Aceita` · `Substituída por NNNN` · `Abandonada`.

ADRs marcados como **retroativos** registram decisões tomadas antes de adotarmos os ADRs (out/2026), reconstruídas a partir dos commits, da documentação e das conversas da época.

## Índice

| Nº | Decisão | Status |
|---|---|---|
| [0001](0001-registrar-decisoes-com-adrs.md) | Registrar decisões com ADRs | Aceita |
| [0002](0002-armazenamento-em-json.md) | Armazenamento em arquivos JSON, sem banco de dados | Aceita |
| [0003](0003-cloudinary-para-url-publica.md) | Cloudinary como URL pública temporária para o Instagram | Aceita |
| [0004](0004-gemini-com-reserva-automatica.md) | Gemini primeiro, com reserva automática em outros provedores | Aceita |
| [0005](0005-claude-code-do-plano-como-provedor.md) | Claude Code do plano Pro/Max como provedor de IA | Aceita |
| [0006](0006-remover-openai.md) | Remover a OpenAI do projeto | Aceita |
| [0007](0007-claude-haiku-como-reserva.md) | Claude Haiku 4.5 como modelo da reserva | Substituída por 0008 |
| [0008](0008-claude-sonnet-como-reserva.md) | Claude Sonnet 5.5 (esforço médio) como modelo da reserva | Aceita |
| [0009](0009-remotion-para-composicao.md) | Remotion para compor, pré-visualizar e renderizar | Aceita |
| [0010](0010-biblioteca-de-imagens-em-vez-de-geracao.md) | Biblioteca pessoal de imagens em vez de gerar imagens por IA | Substituída em parte por 0022 |
| [0011](0011-editor-automatico.md) | Editor automático, não editor manual | Substituída em parte por 0037 |
| [0012](0012-render-em-processo-separado.md) | Render em MP4 num processo separado, com o código do frontend | Aceita |
| [0013](0013-workflow-kanban-github-projects.md) | Workflow Kanban no GitHub Projects | Substituída por 0014 |
| [0014](0014-board-em-arquivo-e-commit-por-tarefa.md) | Board em arquivo e um commit por tarefa, sem branches nem PRs | Aceita |
| [0015](0015-framework-de-testes.md) | Framework de testes: Jest | Aceita |
| [0016](0016-bordoes-de-abertura-e-final.md) | Bordões de abertura e de final na biblioteca | Substituída em parte por 0039 |
| [0017](0017-troca-de-imagem-rapida-e-chat-na-cena-certa.md) | Troca de imagem rápida e chat que acerta a cena | Aceita |
| [0018](0018-legenda-sincronizada-com-a-voz.md) | Legenda sincronizada com a voz | Substituída em parte por 0040 |
| [0019](0019-roteiro-com-argumento-e-tons-proprios.md) | Roteiro com argumento e tons próprios | Substituída em parte por 0031 |
| [0020](0020-imagens-especificas-memes-e-zoom.md) | Imagens específicas, memes e zoom na medida | Aceita |
| [0021](0021-ideias-a-partir-do-desempenho.md) | Ideias de vídeo a partir do que funcionou no Instagram e no YouTube | Aceita |
| [0022](0022-imagens-da-web-e-controles-da-cena.md) | Imagens só da web, sem biblioteca de imagens, e controles à mão na cena | Substituída em parte por 0037 e 0039 |
| [0023](0023-documentacao-enxuta-com-diagramas.md) | Documentação enxuta em poucos arquivos, com diagramas | Aceita |
| [0024](0024-imagens-do-assunto-do-video.md) | Imagens do assunto do vídeo: a obra guia a busca e a escolha | Aceita |
| [0025](0025-variacoes-volume-e-figurinhas.md) | Mais variações, volume dos efeitos e figurinha na cena | Substituída em parte por 0039 |
| [0026](0026-criacao-autonoma-de-videos.md) | Criação autônoma de vídeos, sem publicar | Aceita |
| [0027](0027-debate-das-ias-antes-de-criar.md) | Duas IAs debatem os temas antes de criar o vídeo | Substituída em parte por 0030 |
| [0028](0028-variedade-nos-temas-do-debate.md) | Variedade nos temas do debate: obra, personagem, hype e uma aposta do nicho | Aceita |
| [0030](0030-debate-em-rodadas-com-veto.md) | Debate em rodadas de temas, com 5 s para o criador vetar | Aceita |
| [0031](0031-tons-editados-no-lugar.md) | Tons editados no lugar, sem "duplicar e editar" | Aceita |
| [0032](0032-bordoes-personalizaveis.md) | Bordões personalizáveis: botão, áudio, animações e o que aparece | Aceita |
| [0033](0033-volta-de-personagens-que-deram-views.md) | Volta de personagens que deram views, sem sugar até a última gota | Aceita |
| [0034](0034-revisao-do-roteiro-pelas-ias.md) | Revisão do roteiro pelas IAs antes da montagem | Aceita |
| [0035](0035-piada-ligada-ao-tema.md) | Uma piada ligada ao tema no roteiro | Abandonada |
| [0036](0036-formatos-de-video-e-tier-list.md) | Formatos de vídeo, com a tier list animada | Aceita |
| [0037](0037-efeitos-da-cena-na-frente-e-chat-secundario.md) | Efeitos da cena na frente, chat secundário | Substituída em parte por 0038 |
| [0038](0038-redesign-linha-de-producao.md) | Redesign do frontend: linha de produção | Aceita |
| [0039](0039-bordao-do-meio.md) | Bordão do meio: um clipe do rodízio na virada do roteiro | Aceita |
| [0040](0040-legenda-completa-com-estilo.md) | Legenda completa ou palavra por palavra, com tamanho e animação | Aceita |
| [0041](0041-corte-da-voz-no-silencio-real.md) | O corte da voz na virada cai no silêncio real do áudio | Aceita |
| [0042](0042-angulo-sem-rival-e-curiosidades.md) | O ângulo sem rival e o formato Curiosidade | Aceita |
| [0043](0043-agendamento-no-instagram-com-publicador-no-render.md) | Agendamento no Instagram com um publicador no Render | Aceita |

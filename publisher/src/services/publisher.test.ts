import { describe, expect, it } from '@jest/globals'
import { PublishError } from '../errors.js'
import { clock, FakeInstagram, FakeMedia, memoryStore } from '../testing/fakes.js'
import { MAX_ATTEMPTS, Publisher, STALE_MS } from './publisher.js'

const MINUTE = 60_000

async function setup(options: { account?: boolean } = {}) {
  const { store } = await memoryStore()
  const time = clock()
  const instagram = new FakeInstagram()
  const media = new FakeMedia()
  const publisher = new Publisher({ store, instagram, media, now: time.now, sleep: async () => undefined, log: () => undefined })
  if (options.account !== false) await store.setAccount('conta-1', 'token-1', time.now())
  const schedule = (minutesFromNow: number, projectId = 'projeto-1') =>
    store.insert(
      {
        projectId,
        videoUrl: `https://res.cloudinary.com/demo/video/upload/${projectId}.mp4`,
        cloudinaryPublicId: `instasearch-shorts/${projectId}`,
        caption: `Legenda de ${projectId}`,
        scheduledFor: new Date(time.now().getTime() + minutesFromNow * MINUTE).toISOString(),
      },
      time.now(),
    )
  return { store, time, instagram, media, publisher, schedule }
}

describe('Publisher.tick', () => {
  it('não publica antes da hora e publica quando ela chega', async () => {
    const { store, time, instagram, media, publisher, schedule } = await setup()
    const item = await schedule(10)

    await publisher.tick()
    expect(instagram.published).toEqual([])
    expect((await store.get(item.id))!.status).toBe('pendente')

    time.advance(10 * MINUTE)
    await publisher.tick()
    const done = (await store.get(item.id))!
    expect(done.status).toBe('publicado')
    expect(done.mediaId).toBe('media-1')
    expect(done.permalink).toBe('https://www.instagram.com/reel/media-1/')
    expect(done.publishedAt).toBe(time.now().toISOString())
    expect(media.destroyed).toEqual(['instasearch-shorts/projeto-1'])
  })

  it('não publica de novo o que já foi publicado', async () => {
    const { time, instagram, publisher, schedule } = await setup()
    await schedule(0)
    await publisher.tick()
    time.advance(MINUTE)
    await publisher.tick()
    expect(instagram.published).toEqual(['container-1'])
  })

  it('publica os vencidos do mais antigo para o mais novo', async () => {
    const { instagram, publisher, schedule } = await setup()
    await schedule(-1, 'novo')
    await schedule(-30, 'antigo')
    await publisher.tick()
    expect(instagram.created.map(c => c.caption)).toEqual(['Legenda de antigo', 'Legenda de novo'])
  })

  it('sem o token, o item falha com o motivo e o vídeo fica no Cloudinary', async () => {
    const { store, media, publisher, schedule } = await setup({ account: false })
    const item = await schedule(0)
    await publisher.tick()
    const failed = (await store.get(item.id))!
    expect(failed.status).toBe('falhou')
    expect(failed.error).toMatch(/token do Instagram/)
    expect(media.destroyed).toEqual([])
  })

  it('erro passageiro: tenta de novo na conferência seguinte, com o mesmo container', async () => {
    const { store, time, instagram, publisher, schedule } = await setup()
    instagram.failures.publish = [new PublishError('Instagram: fora do ar', true)]
    const item = await schedule(0)

    await publisher.tick()
    const waiting = (await store.get(item.id))!
    expect(waiting.status).toBe('pendente')
    expect(waiting.containerId).toBe('container-1')
    expect(waiting.error).toBe('Instagram: fora do ar')

    time.advance(MINUTE)
    await publisher.tick()
    expect((await store.get(item.id))!.status).toBe('publicado')
    expect(instagram.created).toHaveLength(1)
    expect(instagram.published).toEqual(['container-1'])
  })

  it(`erro passageiro que não passa: desiste depois de ${MAX_ATTEMPTS} tentativas`, async () => {
    const { store, time, instagram, publisher, schedule } = await setup()
    instagram.failures.createContainer = Array.from({ length: 10 }, () => new PublishError('Sem resposta do Instagram', true))
    const item = await schedule(0)
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
      await publisher.tick()
      time.advance(MINUTE)
    }
    const failed = (await store.get(item.id))!
    expect(failed.status).toBe('falhou')
    expect(failed.attempts).toBe(MAX_ATTEMPTS)
  })

  it('erro definitivo (token vencido, vídeo recusado): falha na primeira, sem tentar de novo', async () => {
    const { store, instagram, publisher, schedule } = await setup()
    instagram.failures.createContainer = [new PublishError('Instagram: token expirado')]
    const item = await schedule(0)
    await publisher.tick()
    const failed = (await store.get(item.id))!
    expect(failed.status).toBe('falhou')
    expect(failed.attempts).toBe(1)
  })

  it('a resposta do "publicar" se perde: confere o container e não publica outra vez', async () => {
    const { store, instagram, publisher, schedule } = await setup()
    instagram.loseResponse = true
    const item = await schedule(0)
    await publisher.tick()
    const done = (await store.get(item.id))!
    expect(done.status).toBe('publicado')
    expect(done.mediaId).toBe('media-achada')
    expect(instagram.published).toEqual(['container-1'])
  })

  it('o serviço cai depois de publicar e antes de gravar: ao voltar, só grava', async () => {
    const { store, time, instagram, publisher, schedule } = await setup()
    const item = await schedule(0)
    // o estado que uma queda deixa: pego, com o container já publicado no Instagram
    await store.claim(item.id, time.now())
    await store.patch(item.id, { containerId: 'container-da-queda' }, time.now())
    instagram.status.set('container-da-queda', 'PUBLISHED')

    // antes do prazo, o item ainda pode ser de um processo vivo: ninguém toca
    time.advance(STALE_MS - MINUTE)
    await publisher.tick()
    expect((await store.get(item.id))!.status).toBe('publicando')

    time.advance(2 * MINUTE)
    await publisher.tick()
    expect((await store.get(item.id))!.status).toBe('publicado')
    expect(instagram.created).toEqual([])
    expect(instagram.published).toEqual([])
  })

  it('container expirado de uma tentativa antiga: cria outro e publica', async () => {
    const { store, time, instagram, publisher, schedule } = await setup()
    const item = await schedule(0)
    await store.patch(item.id, { containerId: 'container-velho' }, time.now())
    instagram.status.set('container-velho', 'EXPIRED')
    await publisher.tick()
    const done = (await store.get(item.id))!
    expect(done.status).toBe('publicado')
    expect(done.containerId).toBe('container-1')
  })

  it('o Instagram recusa o vídeo no processamento: falha com o motivo', async () => {
    const { store, time, instagram, publisher, schedule } = await setup()
    const item = await schedule(0)
    await store.patch(item.id, { containerId: 'container-ruim' }, time.now())
    instagram.status.set('container-ruim', 'ERROR')
    await publisher.tick()
    const failed = (await store.get(item.id))!
    expect(failed.status).toBe('falhou')
    expect(failed.error).toMatch(/recusou o vídeo/)
  })

  it('dois processos disputam o mesmo item: só um pega', async () => {
    const { store, time, schedule } = await setup()
    const item = await schedule(0)
    const [first, second] = await Promise.all([store.claim(item.id, time.now()), store.claim(item.id, time.now())])
    expect([first, second].filter(Boolean)).toHaveLength(1)
  })

  it('erro do banco fica registrado para o /health', async () => {
    const { store, publisher } = await setup()
    store.due = async () => {
      throw new Error('banco fora do ar')
    }
    await publisher.tick()
    expect(publisher.lastTickError).toBe('banco fora do ar')
    expect(publisher.lastTickAt).not.toBeNull()
  })
})

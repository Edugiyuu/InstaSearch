/**
 * O token do Instagram no publicador (ADR 0043): ele guarda um só, e o PC o substitui ao
 * conectar, ao renovar, ao ligar e a cada agendamento. Fica num módulo à parte, sem os
 * serviços de vídeo, para quem guarda o token (conexão, renovação) importar sem ciclo.
 */

import { AppError } from '../../middleware/errorHandler.js'
import { logger } from '../../utils/logger.js'
import { instagramAccountStorage } from '../storage/index.js'
import { PublisherClient, publisherConfig } from './client.js'

export function publisherClient() {
  const config = publisherConfig()
  if (!config) throw new AppError('Para agendar, configure PUBLISHER_URL e PUBLISHER_SECRET no backend/.env (ver docs/INSTALACAO.md).', 503, 'NO_PUBLISHER')
  return new PublisherClient(config)
}

/** Envia o token atual ao publicador. */
export async function pushAccount(publisher = publisherClient()) {
  const [account] = await instagramAccountStorage.findAll()
  if (!account?.accessToken || !account.accountId) {
    throw new AppError('Conecte a conta do Instagram antes de agendar.', 409, 'NO_INSTAGRAM')
  }
  await publisher.setAccount(account.accountId, account.accessToken)
}

/**
 * Para quem acabou de guardar um token novo: envia sem atrapalhar quem chamou.
 * Sem publicador configurado, não faz nada.
 */
export function pushAccountQuietly() {
  if (!publisherConfig()) return
  pushAccount().then(
    () => logger.info('🔑 Token do Instagram enviado ao publicador'),
    (error: Error) => logger.warn(`⚠️ Não consegui enviar o token ao publicador: ${error.message}`),
  )
}

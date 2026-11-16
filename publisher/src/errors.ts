/** Erro com status HTTP, igual ao AppError do backend. */
export class AppError extends Error {
  constructor(message: string, public statusCode = 500, public code?: string) {
    super(message)
  }
}

/**
 * Falha ao publicar. `transient` diz se vale tentar de novo sozinho (rede caiu, Instagram
 * fora do ar) ou se só o usuário resolve (token vencido, vídeo recusado).
 */
export class PublishError extends Error {
  constructor(message: string, public transient = false) {
    super(message)
  }
}

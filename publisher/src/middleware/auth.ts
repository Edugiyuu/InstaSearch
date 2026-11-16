import { createHash, timingSafeEqual } from 'node:crypto'
import type { RequestHandler } from 'express'
import { AppError } from '../errors.js'

const digest = (value: string) => createHash('sha256').update(value).digest()

/**
 * Só o PC fala com o publicador: todo pedido traz o PUBLISHER_SECRET no cabeçalho
 * `x-publisher-secret`. A comparação é em tempo constante (`timingSafeEqual`), para o tempo
 * de resposta não revelar quantos caracteres do segredo estavam certos; o sha256 antes
 * deixa os dois lados com o mesmo tamanho, que é o que a função exige.
 */
export function requireSecret(secret: string): RequestHandler {
  const expected = digest(secret)
  return (req, _res, next) => {
    const given = req.header('x-publisher-secret') ?? ''
    if (!timingSafeEqual(digest(given), expected)) return next(new AppError('Segredo do publicador ausente ou errado.', 401, 'UNAUTHORIZED'))
    next()
  }
}

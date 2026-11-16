import type { ErrorRequestHandler, RequestHandler } from 'express'
import { AppError } from '../errors.js'

/** O Express 4 não espera `async`: sem isto, um erro numa rota assíncrona derruba o pedido sem resposta. */
export const asyncHandler = (handler: RequestHandler): RequestHandler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next)
}

export const notFound: RequestHandler = (_req, _res, next) => next(new AppError('Rota não encontrada.', 404, 'NOT_FOUND'))

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  // JSON quebrado no corpo: o express.json() avisa com `type`
  if (error?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'BAD_BODY', message: 'O corpo do pedido não é um JSON válido.' } })
    return
  }
  if (error instanceof AppError) {
    res.status(error.statusCode).json({ error: { code: error.code, message: error.message } })
    return
  }
  console.error('Erro inesperado:', error?.message || error)
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Erro interno do publicador.' } })
}

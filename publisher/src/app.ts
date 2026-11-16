import express from 'express'
import { errorHandler, notFound } from './middleware/errorHandler.js'
import { routes } from './routes/index.js'
import type { Publisher } from './services/publisher.js'
import type { Schedules } from './services/schedules.js'

/** Monta o servidor sem abrir a porta: o `index.ts` abre, e o teste sobe numa porta livre. */
export function createApp(deps: { schedules: Schedules; publisher: Publisher; secret: string }) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '100kb' }))
  app.use(routes(deps.schedules, deps.publisher, deps.secret))
  app.use(notFound)
  app.use(errorHandler)
  return app
}

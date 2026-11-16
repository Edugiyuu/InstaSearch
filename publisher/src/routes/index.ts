import { Router } from 'express'
import { schedulesController } from '../controllers/schedulesController.js'
import { requireSecret } from '../middleware/auth.js'
import { asyncHandler } from '../middleware/errorHandler.js'
import type { Publisher } from '../services/publisher.js'
import type { Schedules } from '../services/schedules.js'

export function routes(schedules: Schedules, publisher: Publisher, secret: string) {
  const controller = schedulesController(schedules, publisher)
  const router = Router()

  router.get('/health', controller.health)

  // daqui para baixo, só com o segredo
  router.use(requireSecret(secret))
  router.get('/account', asyncHandler(controller.getAccount))
  router.put('/account', asyncHandler(controller.setAccount))
  router.get('/schedules', asyncHandler(controller.list))
  router.post('/schedules', asyncHandler(controller.create))
  router.get('/schedules/:id', asyncHandler(controller.get))
  router.patch('/schedules/:id', asyncHandler(controller.update))
  router.delete('/schedules/:id', asyncHandler(controller.cancel))

  return router
}

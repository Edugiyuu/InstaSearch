import type { RequestHandler } from 'express'
import type { Publisher } from '../services/publisher.js'
import type { Schedules } from '../services/schedules.js'

/** Os controllers só traduzem HTTP ↔ service. As regras ficam em `services/`. */
export function schedulesController(schedules: Schedules, publisher: Publisher) {
  /** Depois de criar ou mudar, confere a fila já: quem agendou para "agora" não espera 1 minuto. */
  const kick = () => void publisher.tick()

  const list: RequestHandler = async (_req, res) => {
    res.json({ schedules: await schedules.list() })
  }

  const get: RequestHandler = async (req, res) => {
    res.json({ schedule: await schedules.get(req.params.id) })
  }

  const create: RequestHandler = async (req, res) => {
    const schedule = await schedules.create(req.body)
    kick()
    res.status(201).json({ schedule })
  }

  const update: RequestHandler = async (req, res) => {
    const schedule = await schedules.update(req.params.id, req.body)
    kick()
    res.json({ schedule })
  }

  const cancel: RequestHandler = async (req, res) => {
    res.json({ schedule: await schedules.cancel(req.params.id) })
  }

  const getAccount: RequestHandler = async (_req, res) => {
    res.json({ account: await schedules.account() })
  }

  const setAccount: RequestHandler = async (req, res) => {
    res.json({ account: await schedules.setAccount(req.body) })
  }

  /** Sem segredo, para o UptimeRobot: diz só se o laço está vivo, sem nenhum dado da fila. */
  const health: RequestHandler = (_req, res) => {
    res.json({ ok: true, lastTickAt: publisher.lastTickAt, lastTickError: publisher.lastTickError })
  }

  return { list, get, create, update, cancel, getAccount, setAccount, health }
}

/**
 * Publicador do InstaSearch (ADR 0043): guarda os agendamentos que o app do PC envia e
 * publica cada um no Instagram na hora marcada. Roda no Render; o PC pode estar desligado.
 */

import pg from 'pg'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { GraphInstagram } from './providers/instagram.js'
import { CloudinaryHost } from './providers/mediaHost.js'
import { Publisher } from './services/publisher.js'
import { Schedules } from './services/schedules.js'
import { Store } from './storage/store.js'

/** De quanto em quanto tempo a fila é conferida. */
const TICK_MS = 60_000

const config = loadConfig()

const local = /@(localhost|127\.0\.0\.1)[:/]/.test(config.databaseUrl)
const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 3,
  // com o certificado da CA, confere quem é o banco; sem ele, só criptografa a conexão
  ssl: local ? false : config.databaseCaCert ? { ca: config.databaseCaCert } : { rejectUnauthorized: false },
})
// uma conexão ociosa que cai não pode derrubar o processo
pool.on('error', error => console.error('Conexão com o banco caiu:', error.message))

const store = new Store(pool, config.secret)
const media = new CloudinaryHost(config.cloudinary)
const publisher = new Publisher({ store, media, instagram: new GraphInstagram(config.graphBaseUrl) })
const schedules = new Schedules(store, media)

await store.migrate()

createApp({ schedules, publisher, secret: config.secret }).listen(config.port, () => {
  console.log(`Publicador no ar na porta ${config.port}`)
})

// confere já ao ligar (o Render pode ter dormido com posts vencidos) e depois a cada minuto
void publisher.tick()
setInterval(() => void publisher.tick(), TICK_MS)

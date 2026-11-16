/** Lê as variáveis de ambiente uma vez e falha cedo, com o nome do que falta. */

export interface Config {
  port: number
  databaseUrl: string
  databaseCaCert?: string
  secret: string
  cloudinary: { cloudName: string; apiKey: string; apiSecret: string }
  graphBaseUrl: string
}

function required(env: NodeJS.ProcessEnv, name: string) {
  const value = env[name]?.trim()
  if (!value) throw new Error(`Falta a variável de ambiente ${name} (ver publisher/.env.example).`)
  return value
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const secret = required(env, 'PUBLISHER_SECRET')
  if (secret.length < 24) throw new Error('PUBLISHER_SECRET precisa ter pelo menos 24 caracteres.')
  return {
    port: Number(env.PORT) || 3100,
    databaseUrl: required(env, 'DATABASE_URL'),
    databaseCaCert: env.DATABASE_CA_CERT?.trim().replace(/\\n/g, '\n') || undefined,
    secret,
    cloudinary: {
      cloudName: required(env, 'CLOUDINARY_CLOUD_NAME'),
      apiKey: required(env, 'CLOUDINARY_API_KEY'),
      apiSecret: required(env, 'CLOUDINARY_API_SECRET'),
    },
    graphBaseUrl: `https://graph.facebook.com/${env.GRAPH_API_VERSION?.trim() || 'v23.0'}`,
  }
}

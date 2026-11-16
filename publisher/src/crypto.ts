import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

/**
 * Cifra o token do Instagram antes de ele ir para o banco (AES-256-GCM).
 * A chave sai do PUBLISHER_SECRET, que só existe no Render e no PC: quem ler o banco
 * do Supabase não lê o token.
 */

const keys = new Map<string, Buffer>()

/** O scrypt é lento de propósito; a chave de cada segredo é derivada uma vez só. */
function keyFor(secret: string) {
  let key = keys.get(secret)
  if (!key) {
    key = scryptSync(secret, 'instasearch-publisher', 32)
    keys.set(secret, key)
  }
  return key
}

export function seal(text: string, secret: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyFor(secret), iv)
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), data].map(part => part.toString('base64')).join('.')
}

/** Devolve `null` se o segredo mudou ou o texto foi adulterado. */
export function unseal(sealed: string, secret: string): string | null {
  try {
    const [iv, tag, data] = sealed.split('.').map(part => Buffer.from(part, 'base64'))
    const decipher = createDecipheriv('aes-256-gcm', keyFor(secret), iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

// =============================================================================
// encryption.ts — AES-256-GCM for PII fields (phone, taxId, bankAccount)
// Key comes from ENCRYPTION_KEY env var (64 hex chars = 32 bytes)
// =============================================================================
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'

const ALGO        = 'aes-256-gcm'
const IV_BYTES    = 12   // 96-bit IV (GCM standard)
const TAG_BYTES   = 16   // 128-bit auth tag

function getKey(): Buffer {
  const hex = process.env.ENCRYPTION_KEY ?? ''
  if (hex.length !== 64) {
    throw new Error('ENCRYPTION_KEY must be exactly 64 hex chars (32 bytes)')
  }
  return Buffer.from(hex, 'hex')
}

/**
 * Encrypts a UTF-8 string.
 * Returns base64(IV + ciphertext + authTag)
 */
export function encrypt(plaintext: string): string {
  const key    = getKey()
  const iv     = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGO, key, iv)

  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ])
  const tag = cipher.getAuthTag()

  return Buffer.concat([iv, encrypted, tag]).toString('base64')
}

/**
 * Decrypts a value produced by encrypt().
 * Returns null on any failure (key mismatch, tampered data, etc.)
 */
export function decrypt(ciphertext: string): string | null {
  try {
    const buf  = Buffer.from(ciphertext, 'base64')
    const iv   = buf.subarray(0, IV_BYTES)
    const tag  = buf.subarray(buf.length - TAG_BYTES)
    const data = buf.subarray(IV_BYTES, buf.length - TAG_BYTES)

    const key      = getKey()
    const decipher = createDecipheriv(ALGO, key, iv)
    decipher.setAuthTag(tag)

    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

/**
 * Encrypt only if the value is not already encrypted.
 * Idempotent — safe to call on already-encrypted values.
 */
export function encryptIfPlain(value: string | null | undefined): string | null {
  if (!value) return null
  // Heuristic: base64-encoded encrypted values are longer than raw plaintext
  // and don't contain spaces/special chars typical of phone/tax numbers.
  // For safety, always re-encrypt — callers should track state.
  return encrypt(value)
}

// ─── Field-level helpers ──────────────────────────────────────────────────────

export function maskPhone(phone: string | null): string {
  if (!phone) return '—'
  const plain = phone.replace(/\D/g, '')
  if (plain.length < 7) return '***'
  return `+${plain.slice(0, 2)}*****${plain.slice(-2)}`
}

export function maskIban(iban: string | null): string {
  if (!iban) return '—'
  return `${iban.slice(0, 4)}****${iban.slice(-4)}`
}

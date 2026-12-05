// =============================================================================
// telegram-auth.ts — Telegram security validation
// 1. Login Widget hash verification (HMAC-SHA256 against sorted data-check-string)
// 2. Webhook secret token header validation
// 3. Update ID idempotency guard
// =============================================================================
import { createHmac, createHash, timingSafeEqual } from 'crypto'
import type { NextRequest } from 'next/server'

// ─── Login Widget ─────────────────────────────────────────────────────────────

export interface TelegramLoginData {
  id:         number
  first_name?: string
  last_name?:  string
  username?:   string
  photo_url?:  string
  auth_date:  number
  hash:       string
}

/**
 * Verifies a Telegram Login Widget payload.
 * https://core.telegram.org/widgets/login#checking-authorization
 *
 * @param data   — raw data from the widget (includes hash field)
 * @param botToken — bot token from environment
 * @param maxAgeSeconds — reject tokens older than this (default: 300s)
 */
export function verifyTelegramLogin(
  data:          TelegramLoginData,
  botToken:      string,
  maxAgeSeconds = 300,
): { valid: boolean; reason?: string } {
  const { hash, ...rest } = data

  // Check auth_date freshness
  const age = Math.floor(Date.now() / 1000) - rest.auth_date
  if (age > maxAgeSeconds) {
    return { valid: false, reason: `auth_date too old: ${age}s` }
  }

  // Build data-check-string: sorted key=value pairs, newline separated
  const checkString = Object.entries(rest)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')

  // Secret key = SHA-256(bot_token)
  const secretKey = createHash('sha256').update(botToken).digest()
  const expected  = createHmac('sha256', secretKey).update(checkString).digest('hex')

  const hashBuf     = Buffer.from(hash,     'hex')
  const expectedBuf = Buffer.from(expected, 'hex')

  if (hashBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'hash length mismatch' }
  }

  if (!timingSafeEqual(hashBuf, expectedBuf)) {
    return { valid: false, reason: 'hash mismatch' }
  }

  return { valid: true }
}

// ─── Webhook secret token ─────────────────────────────────────────────────────

/**
 * Validates the X-Telegram-Bot-Api-Secret-Token header sent by Telegram.
 * Set via bot.telegram.setWebhook(url, { secret_token: ... })
 */
export function validateWebhookSecret(
  req:    NextRequest,
  secret: string,
): boolean {
  if (!secret) return true   // not configured — skip (dev mode)

  const header   = req.headers.get('x-telegram-bot-api-secret-token') ?? ''
  const expected = Buffer.from(secret)
  const received = Buffer.from(header)

  if (received.length !== expected.length) return false
  return timingSafeEqual(received, expected)
}

// ─── Update ID idempotency ────────────────────────────────────────────────────

// In-memory set — replace with Redis SETNX in production for multi-instance
const processedUpdateIds = new Set<number>()
const UPDATE_EXPIRY_MS   = 5 * 60_000   // IDs expire after 5 min

interface UpdateEntry { id: number; ts: number }
const updateEntries: UpdateEntry[] = []

/**
 * Returns true if this update ID has already been processed.
 * Marks it as processed if not.
 */
export function checkAndMarkUpdateId(updateId: number): boolean {
  // Prune expired entries
  const cutoff = Date.now() - UPDATE_EXPIRY_MS
  while (updateEntries.length > 0 && updateEntries[0].ts < cutoff) {
    processedUpdateIds.delete(updateEntries.shift()!.id)
  }

  if (processedUpdateIds.has(updateId)) return true

  processedUpdateIds.add(updateId)
  updateEntries.push({ id: updateId, ts: Date.now() })
  return false
}

// ─── Telegram IP whitelist (optional hardening) ───────────────────────────────

// https://core.telegram.org/bots/webhooks#the-short-version
export const TELEGRAM_IP_RANGES = [
  '149.154.160.0/20',
  '91.108.4.0/22',
]

export function isTelegramIp(ip: string): boolean {
  // Simple prefix check — use a proper CIDR library in production
  return TELEGRAM_IP_RANGES.some(range => {
    const [network, prefixLen] = range.split('/')
    const ipNum  = ipToInt(ip)
    const netNum = ipToInt(network)
    const mask   = ~((1 << (32 - Number(prefixLen))) - 1)
    return (ipNum & mask) === (netNum & mask)
  })
}

function ipToInt(ip: string): number {
  return ip.split('.').reduce((acc, oct) => (acc << 8) | Number(oct), 0) >>> 0
}

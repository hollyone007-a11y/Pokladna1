// =============================================================================
// rate-limiter.ts — Sliding window rate limiting (in-memory + Redis-ready)
// =============================================================================

// ─── Sliding window (in-memory) ───────────────────────────────────────────────

interface Window {
  hits:    number[]    // timestamps
  blocked: boolean
}

const store = new Map<string, Window>()

export interface RateLimitConfig {
  windowMs:  number   // e.g. 60_000
  max:       number   // requests per window
  blockMs?:  number   // optional hard block duration after violation
}

export interface RateLimitResult {
  ok:        boolean
  remaining: number
  resetAt:   number   // ms until reset
  retryAfter?: number // ms to wait if blocked
}

const DEFAULT: RateLimitConfig = {
  windowMs: 60_000,
  max:      30,
}

export function slidingWindow(key: string, cfg: RateLimitConfig = DEFAULT): RateLimitResult {
  const now   = Date.now()
  const since = now - cfg.windowMs
  let   win   = store.get(key)

  if (!win) {
    win = { hits: [], blocked: false }
    store.set(key, win)
  }

  // Expire hits outside window
  win.hits = win.hits.filter(t => t > since)

  if (win.blocked && cfg.blockMs) {
    const lastHit  = win.hits[win.hits.length - 1] ?? now
    const blockEnd = lastHit + cfg.blockMs
    if (now < blockEnd) {
      return { ok: false, remaining: 0, resetAt: cfg.windowMs, retryAfter: blockEnd - now }
    }
    win.blocked = false
  }

  win.hits.push(now)

  if (win.hits.length > cfg.max) {
    win.blocked = !!cfg.blockMs
    return {
      ok:         false,
      remaining:  0,
      resetAt:    cfg.windowMs,
      retryAfter: cfg.blockMs,
    }
  }

  return {
    ok:        true,
    remaining: cfg.max - win.hits.length,
    resetAt:   cfg.windowMs,
  }
}

// Periodic cleanup — prevent unbounded memory growth
setInterval(() => {
  const cutoff = Date.now() - 300_000
  for (const [k, v] of store) {
    if (v.hits.every(t => t < cutoff)) store.delete(k)
  }
}, 120_000).unref?.()

// ─── Preset configs per use-case ─────────────────────────────────────────────

export const LIMITS = {
  // Telegram bot: 30 messages per minute per user
  telegram:      { windowMs: 60_000,  max: 30 },
  // API general:  60 requests per minute per IP/user
  api:           { windowMs: 60_000,  max: 60 },
  // Webhook:      600 updates per minute (Telegram burst)
  webhook:       { windowMs: 60_000,  max: 600 },
  // Auth:         10 attempts per 15 minutes — block 30min on violation
  auth:          { windowMs: 900_000, max: 10, blockMs: 1_800_000 },
  // Export/heavy: 5 per 10 minutes
  heavy:         { windowMs: 600_000, max: 5 },
} as const satisfies Record<string, RateLimitConfig>

// ─── HTTP middleware helper ───────────────────────────────────────────────────

import type { NextRequest } from 'next/server'

export function getClientKey(req: NextRequest, suffix = ''): string {
  const ip  = req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0] ?? 'unknown'
  return suffix ? `${ip}:${suffix}` : ip
}

// =============================================================================
// /api/telegram/webhook — receives updates from Telegram servers
// Validates secret token, deduplicates update IDs, hands off to bot engine.
// =============================================================================
import { type NextRequest, NextResponse } from 'next/server'
import { validateWebhookSecret, checkAndMarkUpdateId } from '@/lib/security/telegram-auth'
import { writeAuditLog } from '@/lib/security/audit'
import { clientIp } from '@/lib/http'

// Import the singleton bot instance (created once, shared across invocations)
let bot: import('telegraf').Telegraf | null = null

async function getBot() {
  if (bot) return bot
  const { createBot } = await import('@/bot')
  bot = createBot()
  return bot
}

export async function POST(req: NextRequest) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? ''

  // 1. Validate the X-Telegram-Bot-Api-Secret-Token header
  if (secret && !validateWebhookSecret(req, secret)) {
    await writeAuditLog({
      action:      'SYSTEM',
      level:       'WARN',
      resource:    'webhook',
      description: 'Telegram webhook: invalid secret token',
      ipAddress:   clientIp(req),
    })
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }

  // 2. Deduplicate update IDs
  const updateId = typeof body.update_id === 'number' ? body.update_id : null
  if (updateId !== null && checkAndMarkUpdateId(updateId)) {
    // Already processed — ack with 200 so Telegram won't retry
    return NextResponse.json({ ok: true })
  }

  // 3. Dispatch to the Telegraf bot
  try {
    const b = await getBot()
    await b.handleUpdate(body as Parameters<typeof b.handleUpdate>[0])
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    await writeAuditLog({
      action:       'SYSTEM',
      level:        'ERROR',
      resource:     'webhook',
      description:  'Telegram webhook handler error',
      errorMessage: msg,
      metadata:     { updateId },
    })
    // Always return 200 — returning 5xx would cause Telegram to retry endlessly
    return NextResponse.json({ ok: false, error: msg })
  }

  return NextResponse.json({ ok: true })
}

// Telegram only ever sends POST — reject everything else quietly
export async function GET() {
  return NextResponse.json({ error: 'Method not allowed' }, { status: 405 })
}

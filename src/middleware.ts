import { NextResponse, type NextRequest } from 'next/server'
import { jwtVerify } from 'jose'

const SESSION_COOKIE = 'wf_session'

function secret(): Uint8Array {
  return new TextEncoder().encode(
    process.env.AUTH_SECRET || 'dev-secret-change-me-please-32chars-min',
  )
}

async function readSession(
  token: string | undefined,
): Promise<{ role: string } | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, secret())
    return typeof payload.role === 'string' ? { role: payload.role } : null
  } catch {
    return null
  }
}

// ─── Security headers ─────────────────────────────────────────────────────────

function applySecurityHeaders(res: NextResponse): NextResponse {
  res.headers.set('X-Frame-Options', 'SAMEORIGIN')
  res.headers.set('X-Content-Type-Options', 'nosniff')
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(self), payment=()',
  )
  res.headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://telegram.org",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https://t.me https://*.telegram.org",
      "connect-src 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  )
  if (process.env.NODE_ENV === 'production') {
    res.headers.set(
      'Strict-Transport-Security',
      'max-age=63072000; includeSubDomains; preload',
    )
  }
  return res
}

// ─── In-process auth rate limiter (no Redis dependency in middleware) ─────────

const AUTH_WINDOW_MS = 15 * 60 * 1000  // 15 min
const AUTH_MAX       = 20              // attempts per window per IP
const authHits       = new Map<string, number[]>()

function authRateLimitExceeded(ip: string): boolean {
  const now  = Date.now()
  const hits = (authHits.get(ip) ?? []).filter(t => now - t < AUTH_WINDOW_MS)
  hits.push(now)
  authHits.set(ip, hits)
  return hits.length > AUTH_MAX
}

function clientIp(req: NextRequest): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0].trim() ??
    req.headers.get('x-real-ip') ??
    'unknown'
  )
}

// ─── Main middleware ───────────────────────────────────────────────────────────

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl

  // Rate-limit auth endpoints
  if (pathname.startsWith('/api/auth/')) {
    const ip = clientIp(req)
    if (authRateLimitExceeded(ip)) {
      const res = NextResponse.json({ error: 'Too many requests' }, { status: 429 })
      res.headers.set('Retry-After', '900')
      return applySecurityHeaders(res)
    }
  }

  // Webhook: no session check, just pass through with headers
  if (pathname === '/api/telegram/webhook') {
    return applySecurityHeaders(NextResponse.next())
  }

  // Protected routes
  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value)

  if (!session) {
    const url = req.nextUrl.clone()
    url.pathname = '/'
    url.searchParams.set('next', pathname)
    return applySecurityHeaders(NextResponse.redirect(url))
  }

  // Admin area requires more than WORKER role
  if (pathname.startsWith('/admin') && session.role === 'WORKER') {
    const url = req.nextUrl.clone()
    url.pathname = '/dashboard'
    return applySecurityHeaders(NextResponse.redirect(url))
  }

  return applySecurityHeaders(NextResponse.next())
}

export const config = {
  matcher: ['/dashboard/:path*', '/admin/:path*', '/api/auth/:path*', '/api/telegram/webhook'],
}

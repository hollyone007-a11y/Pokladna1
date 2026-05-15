import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError } from "./rbac";

/** Extracts a best-effort client IP from request headers. */
export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ ok: true, data }, { status });
}

export function fail(message: string, status = 400): NextResponse {
  return NextResponse.json({ ok: false, error: message }, { status });
}

/** Maps thrown errors to consistent JSON responses. */
export function handleError(err: unknown): NextResponse {
  if (err instanceof AuthError) return fail(err.message, err.status);
  if (err instanceof ZodError) {
    return fail(err.issues.map((i) => i.message).join("; "), 422);
  }
  console.error("Unhandled API error:", err);
  return fail("Internal server error", 500);
}

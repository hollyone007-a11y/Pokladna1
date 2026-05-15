import type { Role } from "@prisma/client";
import { getSession, type SessionPayload } from "./auth";

/** Role hierarchy: ADMIN > MANAGER > WORKER. */
const RANK: Record<Role, number> = { WORKER: 1, MANAGER: 2, ADMIN: 3 };

export function hasRole(role: Role, atLeast: Role): boolean {
  return RANK[role] >= RANK[atLeast];
}

export class AuthError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Requires a valid session; throws AuthError(401) otherwise. */
export async function requireSession(): Promise<SessionPayload> {
  const session = await getSession();
  if (!session) throw new AuthError(401, "Authentication required");
  return session;
}

/** Requires a session with at least the given role; throws AuthError. */
export async function requireRole(atLeast: Role): Promise<SessionPayload> {
  const session = await requireSession();
  if (!hasRole(session.role, atLeast)) {
    throw new AuthError(403, "Insufficient permissions");
  }
  return session;
}

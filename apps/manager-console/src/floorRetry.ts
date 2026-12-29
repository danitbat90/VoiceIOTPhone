export type FloorAttempt<T> = { idempotencyKey: string; payload: T };

const memory = new Map<string, FloorAttempt<unknown>>();
const PREFIX = "gaia-floor-retry:";

function storage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** The unresolved attempt for this scope, kept until the server gives a definitive answer. */
export function pendingAttempt<T>(scope: string): FloorAttempt<T> | null {
  const held = memory.get(scope);
  if (held) return held as FloorAttempt<T>;
  try {
    const raw = storage()?.getItem(PREFIX + scope);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FloorAttempt<T>;
    if (typeof parsed?.idempotencyKey !== "string" || !parsed.idempotencyKey || !parsed.payload) return null;
    memory.set(scope, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function startAttempt<T>(scope: string, payload: T): FloorAttempt<T> {
  const existing = pendingAttempt<T>(scope);
  if (existing) return existing;
  const attempt = { idempotencyKey: crypto.randomUUID(), payload };
  memory.set(scope, attempt);
  try { storage()?.setItem(PREFIX + scope, JSON.stringify(attempt)); } catch { /* The in-memory copy still covers this page. */ }
  return attempt;
}

export function clearAttempt(scope: string) {
  memory.delete(scope);
  try { storage()?.removeItem(PREFIX + scope); } catch { /* Storage may be unavailable. */ }
}

/** Errors after which the server is known not to have applied the request. */
export function definitiveFailure(cause: unknown): boolean {
  const code = typeof cause === "object" && cause !== null && "code" in cause ? String(cause.code).replace(/^functions\//, "") : "";
  return ["invalid-argument", "failed-precondition", "permission-denied", "unauthenticated", "not-found", "already-exists", "resource-exhausted"].includes(code);
}

export async function sendAttempt<T extends object>(scope: string, payload: T, send: (request: T & { idempotencyKey: string }) => Promise<unknown>) {
  const attempt = startAttempt(scope, payload);
  try {
    const result = await send({ ...attempt.payload, idempotencyKey: attempt.idempotencyKey });
    clearAttempt(scope);
    return result;
  } catch (cause) {
    if (definitiveFailure(cause)) clearAttempt(scope);
    throw cause;
  }
}

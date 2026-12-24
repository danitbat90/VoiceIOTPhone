const PREFIX = "gaia-retry:";

export function retryStorageKey(scope: string) {
  return PREFIX + scope;
}

export function readRetryKey(scope: string, signature: string, storage: Pick<Storage, "getItem"> | null = defaultStorage()) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(retryStorageKey(scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { signature?: unknown; key?: unknown };
    return parsed.signature === signature && typeof parsed.key === "string" && parsed.key ? parsed.key : null;
  } catch {
    return null;
  }
}

export function writeRetryKey(scope: string, signature: string, key: string, storage: Pick<Storage, "setItem"> | null = defaultStorage()) {
  if (!storage) return;
  try {
    storage.setItem(retryStorageKey(scope), JSON.stringify({ signature, key }));
  } catch {
    /* Private mode can reject storage; the in-memory key still protects the current page. */
  }
}

export function clearRetryKey(scope: string, storage: Pick<Storage, "removeItem"> | null = defaultStorage()) {
  if (!storage) return;
  try {
    storage.removeItem(retryStorageKey(scope));
  } catch {
    /* Ignore storage failures after a completed attempt. */
  }
}

function defaultStorage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

import { describe, expect, it } from "vitest";
import { clearRetryKey, readRetryKey, writeRetryKey } from "./retryKey";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

describe("retry keys", () => {
  it("reuses the same key for the same signature after a reload", () => {
    const storage = memoryStorage();
    writeRetryKey("order:s1", "[\"s1\"]", "key-1", storage);
    expect(readRetryKey("order:s1", "[\"s1\"]", storage)).toBe("key-1");
    expect(readRetryKey("order:s1", "[\"s2\"]", storage)).toBeNull();
  });

  it("persists the attempt key in sessionStorage and reuses it for the same signature", () => {
    sessionStorage.clear();
    writeRetryKey("order:s1", "[\"s1\"]", "session-key");
    expect(sessionStorage.getItem("gaia-retry:order:s1")).toContain("session-key");
    expect(readRetryKey("order:s1", "[\"s1\"]")).toBe("session-key");
    expect(readRetryKey("order:s1", "[\"other\"]")).toBeNull();
    clearRetryKey("order:s1");
    expect(sessionStorage.getItem("gaia-retry:order:s1")).toBeNull();
  });

  it("clears a completed attempt without touching another scope", () => {
    const storage = memoryStorage();
    writeRetryKey("order:s1", "a", "key-1", storage);
    writeRetryKey("cash:s1", "a", "key-2", storage);
    clearRetryKey("order:s1", storage);
    expect(readRetryKey("order:s1", "a", storage)).toBeNull();
    expect(readRetryKey("cash:s1", "a", storage)).toBe("key-2");
  });
});

import { httpsCallable, type Functions } from "firebase/functions";
import type { TableEntryTokenState, TableProfile, UserProfile } from "./types";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export type TableEntryTokenAction = "issue" | "disable" | "enable" | "revoke";

export type TableEntryPresence = "NONE" | TableEntryTokenState;

export interface TableEntryTokenResult {
  tableId: string;
  publicTokenState: TableEntryTokenState;
  publicToken?: string;
  entryPath?: string;
}

export interface TableEntryControlState {
  canIssue: boolean;
  canReplace: boolean;
  canDisable: boolean;
  canEnable: boolean;
  canRevoke: boolean;
  showUrl: boolean;
  showQr: boolean;
}

export function mapTableEntryFields(data: Record<string, unknown>): Pick<TableProfile, "publicToken" | "publicTokenState"> {
  const token = typeof data.publicToken === "string" && TOKEN_PATTERN.test(data.publicToken) ? data.publicToken : null;
  const state = data.publicTokenState === "ACTIVE" || data.publicTokenState === "DISABLED" || data.publicTokenState === "REVOKED"
    ? data.publicTokenState
    : null;
  if (!token || !state) return { publicToken: null, publicTokenState: null };
  return { publicToken: token, publicTokenState: state };
}

export function tableEntryPresence(table: Pick<TableProfile, "publicToken" | "publicTokenState">): TableEntryPresence {
  if (!table.publicToken || !table.publicTokenState) return "NONE";
  return table.publicTokenState;
}

/** Mirrors `staffMayManageTable` in functions/tableSession.js. The callable remains the authority. */
export function mayManageTableEntry(
  profile: Pick<UserProfile, "role" | "active" | "restaurantIds" | "restaurantId" | "branchId">,
  table: Pick<TableProfile, "restaurantId" | "branchId">,
): boolean {
  if (profile.active !== true) return false;
  if (profile.role === "PLATFORM_ADMIN") return true;
  if (profile.role === "RESTAURANT_OWNER") return profile.restaurantIds.includes(table.restaurantId);
  if (profile.role === "SHIFT_MANAGER") {
    return profile.restaurantId === table.restaurantId
      && profile.branchId === table.branchId
      && Boolean(profile.branchId);
  }
  return false;
}

export function tableEntryControls(presence: TableEntryPresence): TableEntryControlState {
  return {
    canIssue: presence === "NONE",
    canReplace: presence !== "NONE",
    canDisable: presence === "ACTIVE",
    canEnable: presence === "DISABLED",
    canRevoke: presence === "ACTIVE" || presence === "DISABLED",
    showUrl: presence !== "NONE",
    showQr: presence === "ACTIVE",
  };
}

/** Guest Web path. Matches `guestTableEntryPath` on the server. */
export function guestTableEntryPath(publicToken: string): string {
  return `/g/${encodeURIComponent(publicToken)}`;
}

/**
 * Absolute guest URL for the page the staff member is using.
 * `origin` must be a browser origin such as window.location.origin.
 */
export function guestTableEntryUrl(origin: string, publicToken: string): string | null {
  if (!TOKEN_PATTERN.test(publicToken)) return null;
  let base: string;
  try {
    base = new URL(origin).origin;
  } catch {
    return null;
  }
  return `${base}${guestTableEntryPath(publicToken)}`;
}

export function tableEntryCallableInput(input: { tableId: string; action?: TableEntryTokenAction }): {
  tableId: string;
  action: TableEntryTokenAction;
} {
  return {
    tableId: String(input.tableId ?? "").trim(),
    action: input.action ?? "issue",
  };
}

export function normalizeTableEntryTokenResult(
  data: Partial<TableEntryTokenResult> | null | undefined,
  fallbackTableId: string,
): TableEntryTokenResult {
  const publicToken = typeof data?.publicToken === "string" && TOKEN_PATTERN.test(data.publicToken) ? data.publicToken : undefined;
  const publicTokenState = data?.publicTokenState;
  if (publicTokenState !== "ACTIVE" && publicTokenState !== "DISABLED" && publicTokenState !== "REVOKED") {
    throw new Error("Table entry update returned an unexpected status.");
  }
  return {
    tableId: typeof data?.tableId === "string" && data.tableId ? data.tableId : fallbackTableId,
    publicTokenState,
    ...(publicToken
      ? {
          publicToken,
          entryPath: typeof data?.entryPath === "string" && data.entryPath.startsWith("/g/")
            ? data.entryPath
            : guestTableEntryPath(publicToken),
        }
      : {}),
  };
}

export async function issueTableEntryToken(
  functionsClient: Functions,
  input: { tableId: string; action?: TableEntryTokenAction },
): Promise<TableEntryTokenResult> {
  const payload = tableEntryCallableInput(input);
  const callable = httpsCallable<typeof payload, TableEntryTokenResult>(functionsClient, "issueTableEntryToken");
  const result = await callable(payload);
  return normalizeTableEntryTokenResult(result.data, payload.tableId);
}

export interface OpenTableSessionResult {
  sessionId: string;
  sessionCreated: boolean;
  guestLimit: number | null;
}

export async function openTableSession(
  functionsClient: Functions,
  input: { tableId: string; guestLimit: number },
): Promise<OpenTableSessionResult> {
  const tableId = input.tableId.trim();
  const guestLimit = input.guestLimit;
  const callable = httpsCallable<{ tableId: string; guestLimit: number }, { sessionId?: unknown; sessionCreated?: unknown; guestLimit?: unknown }>(
    functionsClient,
    "openTableSession",
  );
  const result = await callable({ tableId, guestLimit });
  const sessionId = typeof result.data?.sessionId === "string" ? result.data.sessionId : "";
  if (!sessionId) throw new Error("open-table-failed");
  const returnedLimit = result.data?.guestLimit;
  return {
    sessionId,
    sessionCreated: result.data?.sessionCreated === true,
    guestLimit: typeof returnedLimit === "number" && Number.isInteger(returnedLimit) ? returnedLimit : null,
  };
}

export async function copyGuestEntryUrl(
  url: string,
  writeText: (value: string) => Promise<void>,
): Promise<void> {
  await writeText(url);
}

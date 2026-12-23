import { httpsCallable, type Functions } from "firebase/functions";
import type { TableArea, TableEntryTokenState, TableShape, TableSize, UserProfile } from "./types";
import { tableShapeOf, tableSizeOf, tableSeatsOf, normalizeTableArea } from "./tableSettings";

export type SeatingVisualStatus = "FREE" | "SEATED" | "PAYING" | "NEEDS_CLEARING" | "NEEDS_ATTENTION";

export interface SeatingParticipant {
  authUid: string;
  displayName: string | null;
}

export interface SeatingSessionView {
  sessionId: string;
  openedAt: string | null;
  guestLimit: number | null;
  seatedGuestCount: number | null;
  participantCount: number;
  participants: SeatingParticipant[];
  currency: string;
  grossTotalMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  openOrderCount: number;
  activeTaskCount: number;
}

export interface SeatingTableView {
  id: string;
  label: string;
  active: boolean;
  area: TableArea | null;
  posX: number | null;
  posY: number | null;
  seatingStatus: SeatingVisualStatus;
  previousClearing?: { eventId: string; sessionId: string; at: string | null };
  clearingSessionId?: string | null;
  clearingSinceMs?: number | null;
  seats?: number | null;
  tableShape?: TableShape;
  tableSize?: TableSize;
  clearingOutstandingMinor: number;
  publicToken: string | null;
  publicTokenState: TableEntryTokenState | null;
  session: SeatingSessionView | null;
}

export interface WaitlistEntryView {
  entryId: string;
  guestName: string;
  partySize: number;
  phone: string | null;
  notes: string | null;
  status: "WAITING" | "SEATING";
  createdAt: string | null;
}

export interface SeatingBoardSnapshot {
  cleared?: Array<{ tableId: string; label: string; clearingSessionId: string; undoId: string }>;
  restaurantId: string;
  branchId: string;
  canManageWaitlist: boolean;
  tables: SeatingTableView[];
  waitlist: WaitlistEntryView[];
}

/** StationConsole uses a UI-only principal. The callable checks the station device. */
type SeatProfile = Pick<UserProfile, "role" | "active" | "restaurantIds" | "restaurantId" | "branchId"> & { uid?: string };

export function maySeatParty(
  profile: SeatProfile,
  table: { restaurantId: string; branchId: string },
): boolean {
  if (profile.active !== true) return false;
  if (profile.role === "PLATFORM_ADMIN") return true;
  if (profile.role === "RESTAURANT_OWNER") return profile.restaurantIds.includes(table.restaurantId);
  if (profile.role === "SHIFT_MANAGER" || (profile.role === "HOSTESS" && profile.uid === "")) {
    return profile.restaurantId === table.restaurantId
      && Boolean(profile.branchId)
      && profile.branchId === table.branchId;
  }
  return false;
}

/** Floor-plan edits are limited to platform admins and the restaurant's owner. */
export function mayEditFloorPlan(
  profile: SeatProfile,
  scope: { restaurantId: string },
): boolean {
  if (profile.active !== true) return false;
  if (profile.role === "PLATFORM_ADMIN") return true;
  return profile.role === "RESTAURANT_OWNER" && profile.restaurantIds.includes(scope.restaurantId);
}

/** The waitlist is a station tool, not a personal worker permission. */
export function mayManageWaitlist(
  profile: SeatProfile,
  scope: { restaurantId: string; branchId: string },
): boolean {
  if (profile.active !== true) return false;
  if (profile.role === "PLATFORM_ADMIN") return true;
  return profile.role === "HOSTESS"
    && profile.uid === ""
    && profile.restaurantId === scope.restaurantId
    && profile.branchId === scope.branchId;
}

export function guestLimitChangeAllowed(next: number, participantCount: number): boolean {
  return Number.isInteger(next)
    && next >= 1
    && next <= 40
    && next >= participantCount;
}

const STATUSES = new Set<SeatingVisualStatus>(["FREE", "SEATED", "PAYING", "NEEDS_CLEARING", "NEEDS_ATTENTION"]);

function whole(value: unknown): number | null {
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
}

function percent(value: unknown): number | null {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100) return null;
  return number;
}

export function normalizeSeatingBoard(data: unknown, fallback: { restaurantId: string; branchId: string }): SeatingBoardSnapshot {
  const row = data && typeof data === "object" ? data as Record<string, unknown> : {};
  const tables = Array.isArray(row.tables) ? row.tables : [];
  const waitlist = Array.isArray(row.waitlist) ? row.waitlist : [];
  return {
    restaurantId: typeof row.restaurantId === "string" ? row.restaurantId : fallback.restaurantId,
    branchId: typeof row.branchId === "string" ? row.branchId : fallback.branchId,
    canManageWaitlist: row.canManageWaitlist === true,
    ...(Array.isArray(row.cleared) ? { cleared: row.cleared.filter((item) =>
      item && [item.tableId, item.label, item.clearingSessionId, item.undoId].every((v) => typeof v === "string" && v.length > 0)) } : {}),
    tables: tables.map((entry) => normalizeTable(entry)).filter((entry): entry is SeatingTableView => entry !== null),
    waitlist: waitlist.map((entry) => normalizeWait(entry)).filter((entry): entry is WaitlistEntryView => entry !== null),
  };
}

function normalizeTable(value: unknown): SeatingTableView | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || !row.id) return null;
  const status = STATUSES.has(row.seatingStatus as SeatingVisualStatus) ? row.seatingStatus as SeatingVisualStatus : "FREE";
  const previous = row.previousClearing as Record<string, unknown> | undefined;
  const tokenState = row.publicTokenState === "ACTIVE" || row.publicTokenState === "DISABLED" || row.publicTokenState === "REVOKED"
    ? row.publicTokenState
    : null;
  return {
    id: row.id,
    label: typeof row.label === "string" ? row.label : "",
    active: row.active !== false,
    area: normalizeTableArea(row.area),
    posX: percent(row.posX),
    posY: percent(row.posY),
    seatingStatus: status,
    ...(typeof previous?.eventId === "string" && typeof previous.sessionId === "string"
      ? { previousClearing: { eventId: previous.eventId, sessionId: previous.sessionId, at: typeof previous.at === "string" ? previous.at : null } } : {}),
    clearingSessionId: status === "NEEDS_CLEARING" && typeof row.clearingSessionId === "string"
      ? row.clearingSessionId.trim() || null : null,
    clearingSinceMs: status === "NEEDS_CLEARING" && typeof row.clearingSinceMs === "number" && Number.isFinite(row.clearingSinceMs)
      && row.clearingSinceMs > 0 ? row.clearingSinceMs : null,
    seats: tableSeatsOf(row.seats),
    tableShape: tableShapeOf(row.tableShape),
    tableSize: tableSizeOf(row.tableSize),
    clearingOutstandingMinor: Math.max(0, whole(row.clearingOutstandingMinor) ?? 0),
    publicToken: typeof row.publicToken === "string" ? row.publicToken : null,
    publicTokenState: tokenState,
    session: normalizeSession(row.session),
  };
}

function normalizeSession(value: unknown): SeatingSessionView | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.sessionId !== "string" || !row.sessionId) return null;
  const participants = Array.isArray(row.participants) ? row.participants : [];
  return {
    sessionId: row.sessionId,
    openedAt: typeof row.openedAt === "string" ? row.openedAt : null,
    guestLimit: whole(row.guestLimit),
    seatedGuestCount: whole(row.seatedGuestCount),
    participantCount: Math.max(0, whole(row.participantCount) ?? participants.length),
    participants: participants.flatMap((person) => {
      if (!person || typeof person !== "object") return [];
      const entry = person as Record<string, unknown>;
      if (typeof entry.authUid !== "string" || !entry.authUid) return [];
      return [{
        authUid: entry.authUid,
        displayName: typeof entry.displayName === "string" && entry.displayName ? entry.displayName : null,
      }];
    }),
    currency: typeof row.currency === "string" && /^[A-Z]{3}$/.test(row.currency) ? row.currency : "ILS",
    grossTotalMinor: Math.max(0, whole(row.grossTotalMinor) ?? 0),
    paidMinor: Math.max(0, whole(row.paidMinor) ?? 0),
    outstandingMinor: Math.max(0, whole(row.outstandingMinor) ?? 0),
    openOrderCount: Math.max(0, whole(row.openOrderCount) ?? 0),
    activeTaskCount: Math.max(0, whole(row.activeTaskCount) ?? 0),
  };
}

function normalizeWait(value: unknown): WaitlistEntryView | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.entryId !== "string" || !row.entryId) return null;
  return {
    entryId: row.entryId,
    guestName: typeof row.guestName === "string" ? row.guestName : "",
    partySize: Math.max(0, whole(row.partySize) ?? 0),
    phone: typeof row.phone === "string" && row.phone ? row.phone : null,
    notes: typeof row.notes === "string" && row.notes ? row.notes : null,
    status: row.status === "SEATING" ? "SEATING" : "WAITING",
    createdAt: typeof row.createdAt === "string" ? row.createdAt : null,
  };
}

async function call<Input, Output>(functionsClient: Functions, name: string, input: Input): Promise<Output> {
  const fn = httpsCallable<Input, Output>(functionsClient, name);
  const result = await fn(input);
  return result.data;
}

export interface FloorPlanTableUpdate {
  tableId: string;
  area: TableArea | null;
  posX: number | null;
  posY: number | null;
}

export async function saveFloorPlan(
  functionsClient: Functions,
  input: { branchId: string; tables: FloorPlanTableUpdate[] },
): Promise<{ updated: number }> {
  const data = await call<typeof input, { updated?: unknown }>(functionsClient, "saveFloorPlan", input);
  return { updated: typeof data.updated === "number" ? data.updated : input.tables.length };
}

export async function getSeatingBoard(
  functionsClient: Functions,
  input: { restaurantId: string; branchId: string },
): Promise<SeatingBoardSnapshot> {
  const data = await call<typeof input, unknown>(functionsClient, "getSeatingBoard", input);
  return normalizeSeatingBoard(data, input);
}

export async function updateTableGuestLimit(
  functionsClient: Functions,
  input: { tableId: string; guestLimit: number },
): Promise<{ guestLimit: number; participantCount: number }> {
  return call(functionsClient, "updateTableGuestLimit", input);
}

export async function clearTable(
  functionsClient: Functions,
  input: { tableId: string; clearingSessionId: string; undoId?: string; correction?: { eventId: string; currentSessionId: string; reason: string } },
): Promise<{ seatingStatus: string; undoId?: string }> {
  return call(functionsClient, "clearTable", input);
}

export interface MoveTableInput {
  sessionId: string;
  fromTableId: string;
  toTableId: string;
}

export async function moveTable(functionsClient: Functions, input: MoveTableInput): Promise<MoveTableInput> {
  return call(functionsClient, "seatWaitlistParty", { ...input, action: "MOVE_TABLE" });
}

export async function addWaitlistEntry(
  functionsClient: Functions,
  input: { restaurantId: string; branchId: string; guestName: string; partySize: number; phone?: string; notes?: string },
): Promise<{ entryId: string }> {
  return call(functionsClient, "addWaitlistEntry", input);
}

export async function removeWaitlistEntry(
  functionsClient: Functions,
  input: { entryId: string },
): Promise<{ removed: boolean }> {
  return call(functionsClient, "removeWaitlistEntry", input);
}

export interface SeatWaitlistResult {
  entryId: string;
  sessionId: string | null;
  guestLimit: number | null;
  sessionCreated: boolean;
  entryRemoved: boolean;
  entryRetained: boolean;
  outcome: "SEATED" | "TABLE_ALREADY_OPEN";
}

export async function seatWaitlistParty(
  functionsClient: Functions,
  input: { entryId: string; tableId: string },
): Promise<SeatWaitlistResult> {
  const data = await call<typeof input, Record<string, unknown>>(functionsClient, "seatWaitlistParty", input);
  const sessionCreated = data.sessionCreated === true;
  const entryRemoved = data.entryRemoved === true;
  const guestLimit = data.guestLimit;
  const outcome = data.outcome === "TABLE_ALREADY_OPEN" || !sessionCreated ? "TABLE_ALREADY_OPEN" : "SEATED";
  return {
    entryId: typeof data.entryId === "string" ? data.entryId : input.entryId,
    sessionId: typeof data.sessionId === "string" ? data.sessionId : null,
    guestLimit: typeof guestLimit === "number" && Number.isInteger(guestLimit) ? guestLimit : null,
    sessionCreated,
    entryRemoved: outcome === "SEATED" && entryRemoved,
    entryRetained: data.entryRetained === true || !entryRemoved,
    outcome,
  };
}

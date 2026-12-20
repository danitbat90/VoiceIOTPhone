import { httpsCallable, type Functions } from "firebase/functions";
import {
  Timestamp,
  collection,
  onSnapshot,
  query,
  where,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

export interface OpenTableVisit {
  id: string;
  restaurantId: string;
  branchId: string;
  tableId: string;
  tableLabel: string;
  openedAt: string | null;
}

export interface GuestMenuThreadMessage {
  role: "GUEST" | "ASSISTANT";
  text: string;
}

export interface GuestMenuThreadView {
  id: string;
  messages: GuestMenuThreadMessage[];
  updatedAt: string | null;
}

function iso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string" && value.trim()) return value;
  return null;
}

function mapVisit(id: string, data: Record<string, unknown>): OpenTableVisit | null {
  const restaurantId = String(data.restaurantId ?? "");
  const branchId = String(data.branchId ?? "");
  const tableId = String(data.tableId ?? "");
  if (!restaurantId || !branchId || !tableId || data.status !== "OPEN") return null;
  return {
    id,
    restaurantId,
    branchId,
    tableId,
    tableLabel: String(data.tableLabel ?? ""),
    openedAt: iso(data.openedAt),
  };
}

/**
 * Live open phone visits.
 * Pass `branchId` for a shift manager. Owners and admins omit it.
 */
export function subscribeOpenTableVisits(
  db: Firestore,
  input: { restaurantId: string; branchId?: string | null },
  onChange: (rows: OpenTableVisit[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const constraints = input.branchId
    ? [
      where("restaurantId", "==", input.restaurantId),
      where("branchId", "==", input.branchId),
      where("status", "==", "OPEN"),
    ]
    : [
      where("restaurantId", "==", input.restaurantId),
      where("status", "==", "OPEN"),
    ];
  return onSnapshot(
    query(collection(db, "tableSessions"), ...constraints),
    (snap) => {
      const rows = snap.docs
        .map((row) => mapVisit(row.id, row.data({ serverTimestamps: "estimate" })))
        .filter((row): row is OpenTableVisit => row !== null)
        .sort((a, b) => (b.openedAt ?? "").localeCompare(a.openedAt ?? ""));
      onChange(rows);
    },
    (error) => onError?.(error),
  );
}

/** The server applies current retention before any transcript reaches the browser. */
export function subscribeGuestMenuThreads(
  functions: Functions,
  input: { sessionId: string },
  onChange: (rows: GuestMenuThreadView[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const read = httpsCallable<typeof input, { threads: GuestMenuThreadView[] }>(functions, "getStaffGuestMenuThreads");
  let active = true;
  let inFlight = false;
  const reload = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const result = await read(input);
      if (active) onChange(result.data.threads);
    } catch (cause) {
      if (!active) return;
      onChange([]);
      onError?.(cause instanceof Error ? cause : new Error("Unable to load guest chat."));
    } finally {
      inFlight = false;
    }
  };
  void reload();
  const timer = setInterval(() => void reload(), 5000);
  return () => { active = false; clearInterval(timer); };
}

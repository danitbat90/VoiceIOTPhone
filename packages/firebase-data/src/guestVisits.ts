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

function mapThread(id: string, data: Record<string, unknown>): GuestMenuThreadView {
  const messages = Array.isArray(data.messages) ? data.messages.flatMap((row): GuestMenuThreadMessage[] => {
    if (!row || typeof row !== "object") return [];
    const message = row as Record<string, unknown>;
    const role = message.role === "ASSISTANT" ? "ASSISTANT" : message.role === "GUEST" ? "GUEST" : null;
    const text = String(message.text ?? "").trim();
    if (!role || !text) return [];
    return [{ role, text }];
  }) : [];
  return { id, messages, updatedAt: iso(data.updatedAt) };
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

/** Phone conversation for one open visit. Tenant filters keep the list inside the caller's rules. */
export function subscribeGuestMenuThreads(
  db: Firestore,
  input: { sessionId: string; restaurantId: string; branchId: string },
  onChange: (rows: GuestMenuThreadView[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(
      collection(db, "tableSessions", input.sessionId, "guestMenuThreads"),
      where("restaurantId", "==", input.restaurantId),
      where("branchId", "==", input.branchId),
    ),
    (snap) => {
      onChange(snap.docs.map((row) => mapThread(row.id, row.data({ serverTimestamps: "estimate" }))));
    },
    (error) => onError?.(error),
  );
}

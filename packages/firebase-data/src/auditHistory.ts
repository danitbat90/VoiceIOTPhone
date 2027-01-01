export interface AuditHistoryEntry {
  id: string;
  actorId: string;
  actorName: string;
  role: string;
  action: string;
  restaurantId: string;
  branchId: string;
  reason: string;
  affected: string[];
  before: unknown;
  after: unknown;
  at: number | null;
}

function millis(value: unknown): number | null {
  if (value && typeof value === "object" && "toMillis" in value && typeof (value as { toMillis?: unknown }).toMillis === "function") {
    return Number((value as { toMillis: () => number }).toMillis());
  }
  return null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function collectAffected(record: Record<string, unknown>): string[] {
  const detail = record.detail && typeof record.detail === "object" ? record.detail as Record<string, unknown> : {};
  const keys = ["orderId", "taskId", "tableId", "sessionId", "lineId", "uid", "inviteId", "email", "paymentId", "remakeId"];
  const values = new Set<string>();
  for (const key of keys) {
    const top = text(record[key]);
    const nested = text(detail[key]);
    if (top) values.add(`${key}:${top}`);
    if (nested) values.add(`${key}:${nested}`);
  }
  return [...values];
}

export function mapAuditHistoryEntry(id: string, record: Record<string, unknown>): AuditHistoryEntry {
  const detail = record.detail && typeof record.detail === "object" ? record.detail as Record<string, unknown> : {};
  return {
    id,
    actorId: text(record.actorId),
    actorName: text(record.actorName),
    role: text(record.role) || text(record.actorRole),
    action: text(record.action),
    restaurantId: text(record.restaurantId),
    branchId: text(record.branchId),
    reason: text(detail.reason) || text(record.reason),
    affected: collectAffected(record),
    before: record.before ?? detail.before ?? null,
    after: record.after ?? detail.after ?? null,
    at: millis(record.createdAt) ?? millis(record.at),
  };
}


/** Merge two independently ordered Firestore streams. Only consumed rows advance a cursor. */
export function mergeAuditPage(created: AuditHistoryEntry[], legacy: AuditHistoryEntry[], size: number) {
  const rows: AuditHistoryEntry[] = [];
  let createdCount = 0;
  let legacyCount = 0;
  while (rows.length < size && (createdCount < created.length || legacyCount < legacy.length)) {
    const first = created[createdCount];
    const second = legacy[legacyCount];
    const takeCreated = !second || (first && ((first.at ?? 0) > (second.at ?? 0)
      || (first.at === second.at && first.id >= second.id)));
    const row = takeCreated ? created[createdCount++] : legacy[legacyCount++];
    if (rows.at(-1)?.id !== row.id) rows.push(row);
  }
  return { rows, createdCount, legacyCount };
}

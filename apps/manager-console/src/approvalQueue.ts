export type ApprovalKind = "allergy" | "alcohol" | "quantity" | "other";

export interface ApprovalTask {
  id: string;
  primaryComponent?: boolean;
  approvalPending?: boolean;
  status?: string;
  allergyFlag?: boolean;
  guestAllergens?: string[];
  allergyText?: string;
  hasAllergyDisclosure?: boolean;
  alcoholApproval?: boolean;
  quantityApproval?: boolean;
  nameSnapshot?: string;
  quantity?: number;
  tableLabel?: string;
  tableSessionId?: string;
  guestDisplayName?: string | null;
  createdAtSeconds?: number;
}

export interface PendingApproval {
  taskId: string;
  sessionId: string;
  tableLabel: string;
  name: string;
  quantity: number;
  guestName: string | null;
  guestAllergens: string[];
  allergyText?: string;
  hasAllergyDisclosure?: boolean;
  kinds: ApprovalKind[];
  ageSeconds: number;
}

export function staffCanDecideApproval(
  role: string,
  task: Pick<ApprovalTask, "allergyFlag" | "alcoholApproval" | "quantityApproval">,
): boolean {
  // No approval kind grants a worker exception, including first alcohol.
  void task;
  return role === "SHIFT_MANAGER" || role === "RESTAURANT_OWNER" || role === "PLATFORM_ADMIN";
}

export function approvalKinds(task: Pick<ApprovalTask, "allergyFlag" | "alcoholApproval" | "quantityApproval">): ApprovalKind[] {
  const kinds: ApprovalKind[] = [];
  if (task.allergyFlag === true) kinds.push("allergy");
  if (task.alcoholApproval === true) kinds.push("alcohol");
  if (task.quantityApproval === true) kinds.push("quantity");
  if (kinds.length === 0) kinds.push("other");
  return kinds;
}

export function pendingApprovals(tasks: ApprovalTask[], nowSeconds: number): PendingApproval[] {
  return tasks
    .filter((task) => task.primaryComponent === true && task.approvalPending === true && task.status !== "CANCELLED" && task.status !== "SERVED")
    .filter((task) => String(task.tableSessionId ?? "").trim() && task.id)
    .map((task) => ({
      taskId: task.id,
      sessionId: String(task.tableSessionId),
      tableLabel: String(task.tableLabel ?? ""),
      name: String(task.nameSnapshot ?? ""),
      quantity: Number(task.quantity ?? 0),
      guestName: task.guestDisplayName ? String(task.guestDisplayName) : null,
      guestAllergens: task.allergyFlag === true ? [...(task.guestAllergens ?? [])] : [],
        ...(task.hasAllergyDisclosure ? { hasAllergyDisclosure: true } : {}),
      kinds: approvalKinds(task),
      ageSeconds: task.createdAtSeconds ? Math.max(0, nowSeconds - task.createdAtSeconds) : 0,
    }))
    .sort((left, right) => right.ageSeconds - left.ageSeconds);
}

export interface RemakePricing {
  priceMinor?: number;
  currency?: string;
  canWaive?: boolean;
  canChargeTwice?: boolean;
}

export interface RemakeIssue extends RemakePricing {
  remakeId: string;
  sessionId: string;
  tableLabel: string;
  name: string;
  guestName: string | null;
  reason: string | null;
  charge: string | null;
}

export interface ComplaintIssue {
  requestId: string;
  sessionId: string;
  tableLabel: string;
  kind: string;
  note: string;
  remakeRequested: boolean;
  remakeDeclined?: boolean;
  managerStatus?: string | null;
}

export function pendingRemakePricing(rows: Array<RemakeIssue & { status?: string }>): RemakeIssue[] {
  return rows.filter((row) => row.remakeId && !row.charge && row.status !== "CANCELLED");
}

export function pendingComplaints(rows: Array<ComplaintIssue & { status?: string; complaint?: boolean }>): ComplaintIssue[] {
  return rows.filter((row) => row.requestId && row.note && (row.managerStatus === "PENDING" || (!row.managerStatus && row.status !== "COMPLETED" && row.status !== "CANCELLED")) && row.complaint !== false);
}

export function staffCanCorrectSentItems(role: string): boolean {
  return role === "SHIFT_MANAGER" || role === "RESTAURANT_OWNER" || role === "PLATFORM_ADMIN";
}

export function staffCanCloseUnpaidSeat(role: string): boolean {
  return role === "SHIFT_MANAGER" || role === "PLATFORM_ADMIN";
}

export function staffCanRecoverExceptionalClosure(role: string): boolean {
  return role === "SHIFT_MANAGER";
}

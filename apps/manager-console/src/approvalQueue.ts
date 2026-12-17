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
  if (role === "SHIFT_MANAGER" || role === "RESTAURANT_OWNER" || role === "PLATFORM_ADMIN") return true;
  if (role !== "WAITER") return false;
  return task.alcoholApproval === true && task.allergyFlag !== true && task.quantityApproval !== true;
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

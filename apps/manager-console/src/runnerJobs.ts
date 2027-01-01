export type RunnerTone = "normal" | "orange" | "red";

export interface RunnerTask {
  id: string;
  orderId?: string;
  isDrink?: boolean;
  orderComponentId?: string;
  preparationStationId?: string;
  parentNameSnapshot?: string;
  preparationVersion?: number;
  readyBatchId?: string;
  servedBatchId?: string;
  readyAtSeconds?: number;
  eligibleAtSeconds?: number;
  serviceTiming?: string;
  originalTiming?: string;
  releaseAt?: string;
  priorStatus?: string;
  notes?: string;
  noteTranslations?: Record<string, string>;
  approvalPending?: boolean;
  approvalRejected?: boolean;
  approvedByName?: string | null;
  allergyText?: string;
  hasAllergyDisclosure?: boolean;
  status?: string;
  nameSnapshot?: string;
  quantity?: number;
  tableLabel?: string;
  tableSessionId?: string;
  preparationStationNameSnapshot?: string;
  course?: string;
  allergyFlag?: boolean;
  guestAllergens?: string[];
  guestDisplayName?: string | null;
  createdAtSeconds?: number;
  servedAtSeconds?: number;
  movedFromTableId?: string;
  movedFromTableLabel?: string;
  remakeFlag?: boolean;
  remakeId?: string;
  remakeReason?: string;
  lastCardAction?: string;
  lastCardSource?: string;
}

export interface RunnerServiceRequest {
  id: string;
  requestVersion?: number;
  sessionId: string;
  tableLabel: string;
  kind: string;
  note?: string;
  guestName?: string;
  noteTranslations?: Record<string, string>;
  requestedAtMs?: number;
  movedFromTableId?: string;
  movedFromTableLabel?: string;
}

export interface RunnerClearingTable {
  id: string;
  label: string;
  clearingSessionId?: string;
  clearingOutstandingMinor: number;
  clearingSinceMs?: number;
}

export interface RunnerJobItem {
  taskId: string;
  version: number;
  name: string;
  quantity: number;
  allergy: boolean;
  guestName: string | null;
  guestAllergens: string[];
  allergyText?: string;
  approvedByName: string | null;
  notes: string;
  noteTranslations?: Record<string, string>;
  modifier: boolean;
  parentName?: string;
  nested?: boolean;
  remake: boolean;
  remakeReason: string;
}

export function storedRemake(task: { remakeFlag?: boolean; remakeReason?: string }): boolean {
  return task.remakeFlag === true || Boolean(task.remakeReason?.trim());
}

const REMAKE_MARK = ":remake:";

/** Must match `remakeKey` in `functions/preparationCard.js`, which validates the same card. */
export function remakeKey(task: Pick<RunnerTask, "remakeFlag" | "remakeId" | "remakeReason" | "orderId" | "orderComponentId">): string {
  if (!storedRemake(task)) return "";
  const component = task.orderComponentId ?? "";
  const at = component.lastIndexOf(REMAKE_MARK);
  const id = task.remakeId || (at >= 0 ? component.slice(at + REMAKE_MARK.length) : "");
  return id ? `remake:${id}` : `remake:${task.orderId ?? ""}/${component.split(":")[0]}`;
}

/** Separates a dish or option component from the remake suffix appended by the backend. */
function componentParts(task: RunnerTask): { option: string | undefined; parentId: string } {
  const component = task.orderComponentId ?? "";
  const at = storedRemake(task) ? component.lastIndexOf(REMAKE_MARK) : -1;
  const base = at >= 0 ? component.slice(0, at) : component;
  const [lineId, option] = base.split(":");
  return { option, parentId: at >= 0 ? `${lineId}${component.slice(at)}` : lineId };
}

export function movedFromLabel(task: { movedFromTableId?: string; movedFromTableLabel?: string }): string {
  return task.movedFromTableLabel?.trim() || task.movedFromTableId?.trim() || "";
}

export function preparationItems(tasks: RunnerTask[]): RunnerJobItem[] {
  // Options are separate tasks, potentially routed to a different station.
  const parents = new Map(tasks.filter((task) => task.orderId && task.orderComponentId)
    .map((task) => [`${task.orderId}/${task.orderComponentId}`, task.nameSnapshot]));
  const items: RunnerJobItem[] = tasks.map((task) => {
    const { option, parentId } = componentParts(task);
    const parent = parents.get(`${task.orderId}/${parentId}`);
    return {
      taskId: task.id,
      version: task.preparationVersion ?? 0,
      name: task.nameSnapshot ?? "",
      quantity: Number(task.quantity ?? 0),
      allergy: Boolean(task.allergyFlag || task.hasAllergyDisclosure || task.allergyText?.trim() || task.guestAllergens?.length),
      guestName: task.guestDisplayName?.trim() || null,
      approvedByName: task.approvedByName?.trim() || null,
      guestAllergens: task.guestAllergens ?? [],
      allergyText: task.allergyText,
      notes: task.notes ?? "",
      noteTranslations: task.noteTranslations,
      modifier: Boolean(option),
      parentName: option ? task.parentNameSnapshot || parent : undefined,
      ...(option && storedRemake(task) && parents.has(`${task.orderId}/${parentId}`) ? { nested: true } : {}),
      remake: storedRemake(task),
      remakeReason: task.remakeReason?.trim() || "",
    };
  });
  // Remake tasks arrive in document order, so place each dish above its options.
  if (!items.some((item) => item.remake)) return items;
  return items.map((item, index) => {
    const task = tasks[index];
    const { parentId } = componentParts(task);
    return { item, group: `${task.orderId ?? ""}/${parentId}` };
  }).sort((left, right) => left.group === right.group
    ? Number(left.item.modifier) - Number(right.item.modifier)
    : left.group < right.group ? -1 : 1).map(({ item }) => item);
}

export function taskHeading(task: RunnerTask, bar: boolean) {
  if (bar) {
    const timing = task.originalTiming || task.serviceTiming || task.releaseAt;
    return timing === "WITH_STARTERS" || timing === "WITH_MAINS" ? timing : "NOW";
  }
  const course = task.course?.toLowerCase().trim();
  if (course === "starter" || course === "starters") return "starter";
  if (course === "dessert" || course === "desserts") return "dessert";
  return "main";
}

export interface PickupJob {
  id: string;
  batchId: string;
  kind: "food" | "drinks";
  tableLabel: string;
  sessionId: string;
  items: RunnerJobItem[];
  ageSeconds: number;
  tone: RunnerTone;
  allergy: boolean;
  heading: string;
  movedFromTableId: string;
  movedFromTableLabel: string;
  remake: boolean;
  remakeReason: string;
  recalled?: boolean;
}

interface ServiceJob {
  id: string;
  kind: "service";
  tableLabel: string;
  sessionId: string;
  requestId: string;
  requestVersion: number;
  requestKind: string;
  guestName: string;
  note: string;
  noteTranslations?: Record<string, string>;
  ageSeconds: number;
  tone: RunnerTone;
  movedFromTableId?: string;
  movedFromTableLabel?: string;
}

interface CashJob {
  id: string;
  kind: "cash";
  tableLabel: string;
  sessionId: string;
  intentId: string;
  guestName: string;
  coveredGuestNames: string[];
  billAmountMinor: number;
  ageSeconds: number;
  tone: RunnerTone;
  movedFromTableId?: string;
  movedFromTableLabel?: string;
}

interface ClearingJob {
  id: string;
  kind: "clearing";
  tableLabel: string;
  tableId: string;
  clearingSessionId?: string;
  outstandingMinor: number;
  ageSeconds: number;
  tone: RunnerTone;
}

export interface RunnerCashRequest {
  intentId: string;
  sessionId: string;
  tableLabel: string;
  guestName?: string;
  coveredGuestNames?: string[];
  billAmountMinor: number;
  createdAtMs?: number;
  movedFromTableId?: string;
  movedFromTableLabel?: string;
}

function floorJobMove(row: { movedFromTableId?: string; movedFromTableLabel?: string }) {
  const movedFromTableLabel = movedFromLabel(row);
  return movedFromTableLabel ? { movedFromTableId: row.movedFromTableId?.trim() || "", movedFromTableLabel } : {};
}

export interface DoneServiceRequest {
  id: string;
  requestVersion?: number;
  sessionId: string;
  tableLabel: string;
  kind: string;
  completedAtMs?: number;
}

export type RunnerJob = PickupJob | ServiceJob | CashJob | ClearingJob;

const DRINK_COURSES = new Set(["drink", "drinks", "beverage"]);
const TONE_RANK: Record<RunnerTone, number> = { red: 0, orange: 1, normal: 2 };
const DONE_WINDOW_SECONDS = 15 * 60;

export function isDrinkPickup(task: { isDrink?: boolean; course?: string; preparationStationNameSnapshot?: string }): boolean {
  if (typeof task.isDrink === "boolean") return task.isDrink;
  const course = String(task.course ?? "").toLowerCase().trim();
  if (DRINK_COURSES.has(course)) return true;
  const station = String(task.preparationStationNameSnapshot ?? "").trim();
  if (/(?:^|\s)bar(?:\b|$)/i.test(station)) return true;
  return /(?:^|\s)בר(?:$|\s)/.test(station);
}

export function runnerTone(ageSeconds: number, orangeSeconds = 120, redSeconds = 300): RunnerTone {
  if (ageSeconds >= redSeconds) return "red";
  if (ageSeconds >= orangeSeconds) return "orange";
  return "normal";
}

function ageFrom(nowSeconds: number, atSeconds: number | undefined): number {
  if (atSeconds == null) return 0;
  return Math.max(0, nowSeconds - atSeconds);
}

function pickupJobs(tasks: RunnerTask[], status: "READY" | "SERVED", nowSeconds: number, orangeSeconds = 120, redSeconds = 300): PickupJob[] {
  const groups = new Map<string, RunnerTask[]>();
  for (const task of tasks) {
    if (task.status !== status || !task.id || task.approvalPending || task.approvalRejected) continue;
    if (status === "SERVED") {
      const servedAge = ageFrom(nowSeconds, task.servedAtSeconds);
      if (!task.servedAtSeconds || servedAge > DONE_WINDOW_SECONDS) continue;
    }
    const sessionId = String(task.tableSessionId ?? "").trim();
    if (!sessionId) continue;
    const heading = taskHeading(task, isDrinkPickup(task));
    const batch = status === "SERVED" ? task.servedBatchId : task.readyBatchId;
    const remake = batch ? "" : remakeKey(task);
    const key = JSON.stringify([sessionId, heading, task.preparationStationId, batch || task.orderId || (status === "SERVED" ? task.id : ""),
      ...(remake ? [remake] : [])]);
    const group = groups.get(key) ?? [];
    group.push(task);
    groups.set(key, group);
  }
  return [...groups].map(([id, group]) => {
    const first = group[0];
    const drinks = isDrinkPickup(first);
    const ageSeconds = Math.max(...group.map((task) => ageFrom(nowSeconds,
      status === "SERVED" ? task.servedAtSeconds : task.readyAtSeconds ?? task.createdAtSeconds)));
    const items = preparationItems(group);
    const moved = group.find((task) => movedFromLabel(task)) ?? first;
    const remakeTask = group.find((task) => storedRemake(task));
    return {
      id, kind: drinks ? "drinks" : "food", heading: taskHeading(first, drinks),
      batchId: (status === "SERVED" ? first.servedBatchId : first.readyBatchId) || "",
      tableLabel: first.tableLabel ?? "", sessionId: first.tableSessionId!,
      items, ageSeconds, tone: runnerTone(ageSeconds, orangeSeconds, redSeconds),
      allergy: items.some((item) => item.allergy),
      movedFromTableId: moved.movedFromTableId?.trim() || "",
      movedFromTableLabel: movedFromLabel(moved),
      remake: Boolean(remakeTask),
      remakeReason: remakeTask?.remakeReason?.trim() || "",
    };
  });
}

export function buildRunnerJobs(input: {
  tasks: RunnerTask[];
  requests: RunnerServiceRequest[];
  cash?: RunnerCashRequest[];
  clearing: RunnerClearingTable[];
  nowSeconds: number;
  orangeMinutes?: number;
  redMinutes?: number;
}): RunnerJob[] {
  const orangeSeconds = (input.orangeMinutes ?? 2) * 60;
  const redSeconds = (input.redMinutes ?? 5) * 60;
  const tone = (ageSeconds: number) => runnerTone(ageSeconds, orangeSeconds, redSeconds);
  const jobs: RunnerJob[] = pickupJobs(input.tasks, "READY", input.nowSeconds, orangeSeconds, redSeconds);
  for (const cash of input.cash ?? []) {
    const ageSeconds = cash.createdAtMs
      ? Math.max(0, Math.floor(input.nowSeconds - cash.createdAtMs / 1000))
      : 0;
    jobs.push({
      id: `cash:${cash.sessionId}:${cash.intentId}`,
      kind: "cash",
      tableLabel: cash.tableLabel,
      sessionId: cash.sessionId,
      intentId: cash.intentId,
      guestName: cash.guestName ?? "",
      coveredGuestNames: cash.coveredGuestNames ?? [],
      billAmountMinor: Math.max(0, cash.billAmountMinor),
      ageSeconds,
      tone: tone(ageSeconds),
      ...floorJobMove(cash),
    });
  }
  for (const request of input.requests) {
    const ageSeconds = request.requestedAtMs
      ? Math.max(0, Math.floor(input.nowSeconds - request.requestedAtMs / 1000))
      : 0;
    jobs.push({
      id: `service:${request.sessionId}:${request.id}`,
      kind: "service",
      tableLabel: request.tableLabel,
      sessionId: request.sessionId,
      requestId: request.id,
      requestVersion: request.requestVersion ?? 0,
      requestKind: request.kind,
      guestName: request.guestName ?? "",
      note: request.note ?? "",
      noteTranslations: request.noteTranslations,
      ageSeconds,
      tone: tone(ageSeconds),
      ...floorJobMove(request),
    });
  }
  for (const table of input.clearing) {
    const ageSeconds = table.clearingSinceMs ? ageFrom(input.nowSeconds, Math.floor(table.clearingSinceMs / 1000)) : 0;
    jobs.push({
      id: `clearing:${table.id}${table.clearingSessionId ? `:${table.clearingSessionId}` : ""}`,
      clearingSessionId: table.clearingSessionId,
      kind: "clearing",
      tableLabel: table.label,
      tableId: table.id,
      outstandingMinor: Math.max(0, table.clearingOutstandingMinor),
      ageSeconds,
      tone: table.clearingOutstandingMinor > 0 ? "red" : tone(ageSeconds),
    });
  }
  jobs.sort((left, right) => {
    const tone = TONE_RANK[left.tone] - TONE_RANK[right.tone];
    if (tone !== 0) return tone;
    const remake = Number("remake" in right && right.remake) - Number("remake" in left && left.remake);
    if (remake !== 0) return remake;
    return right.ageSeconds - left.ageSeconds;
  });
  return jobs;
}

export function recentRunnerPickups(tasks: RunnerTask[], nowSeconds: number): PickupJob[] {
  return pickupJobs(tasks, "SERVED", nowSeconds)
    .sort((left, right) => left.ageSeconds - right.ageSeconds);
}

export function recentDoneServices(requests: DoneServiceRequest[], nowSeconds: number): DoneServiceRequest[] {
  return requests.filter((request) => {
    if (!request.completedAtMs) return false;
    const age = Math.max(0, Math.floor(nowSeconds - request.completedAtMs / 1000));
    return age <= DONE_WINDOW_SECONDS;
  });
}

function recalledId(job: PickupJob): string {
  return job.id.startsWith("recalled:") ? job.id : `recalled:${job.id}`;
}

function pickupTaskIds(job: PickupJob): string[] {
  return job.items.map((item) => item.taskId);
}

function pickupStillReady(job: PickupJob, currentReady: PickupJob[]): boolean {
  const ids = new Set(pickupTaskIds(job));
  return currentReady.some((ready) => ready.id === job.id || ready.items.some((item) => ids.has(item.taskId)));
}

function pickupWasServed(job: PickupJob, tasks: RunnerTask[]): boolean {
  return job.items.every((item) => tasks.find((task) => task.id === item.taskId)?.status === "SERVED");
}

function pickupStillOpen(job: PickupJob, tasks: RunnerTask[]): boolean {
  return job.items.some((item) => {
    const status = tasks.find((task) => task.id === item.taskId)?.status;
    return status === "PENDING" || status === "IN_PROGRESS" || status === "HELD";
  });
}

function recalledFromUndoReady(tasks: RunnerTask[], nowSeconds: number, orangeSeconds: number, redSeconds: number): PickupJob[] {
  const recalledTasks = tasks.filter((task) => task.lastCardAction === "UNDO_READY"
    && (task.status === "PENDING" || task.status === "IN_PROGRESS" || task.status === "HELD"));
  if (recalledTasks.length === 0) return [];
  // UNDO_READY clears readyBatchId and stores the recalled batch in lastCardSource.
  const recalled = recalledTasks.map(task => ({ ...task, status: "READY", readyBatchId: task.lastCardSource }));
  return pickupJobs(recalled, "READY", nowSeconds, orangeSeconds, redSeconds)
    .map((job) => ({ ...job, recalled: true, id: recalledId(job) }));
}

/** Keep a kitchen/bar undo visible as Recalled until the pickup is ready or served again. */
export function nextRecalledPickups(input: {
  previousReady: PickupJob[];
  currentReady: PickupJob[];
  previousRecalled: PickupJob[];
  tasks: RunnerTask[];
  nowSeconds: number;
  orangeMinutes?: number;
  redMinutes?: number;
}): PickupJob[] {
  const orangeSeconds = (input.orangeMinutes ?? 2) * 60;
  const redSeconds = (input.redMinutes ?? 5) * 60;
  const kept = new Map<string, PickupJob>();
  for (const job of [...input.previousRecalled, ...input.previousReady]) {
    if (pickupStillReady(job, input.currentReady) || pickupWasServed(job, input.tasks) || !pickupStillOpen(job, input.tasks)) continue;
    kept.set(recalledId(job), { ...job, recalled: true, id: recalledId(job) });
  }
  for (const job of recalledFromUndoReady(input.tasks, input.nowSeconds, orangeSeconds, redSeconds)) {
    if (pickupStillReady(job, input.currentReady) || pickupWasServed(job, input.tasks)) continue;
    kept.set(job.id, job);
  }
  return [...kept.values()];
}

export type RunnerTone = "normal" | "orange" | "red";

export interface RunnerTask {
  id: string;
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
}

export interface RunnerServiceRequest {
  id: string;
  sessionId: string;
  tableLabel: string;
  kind: string;
  note?: string;
  requestedAtMs?: number;
}

export interface RunnerClearingTable {
  id: string;
  label: string;
  clearingOutstandingMinor: number;
}

export interface RunnerJobItem {
  taskId: string;
  name: string;
  quantity: number;
  allergy: boolean;
  guestName: string | null;
  guestAllergens: string[];
}

interface PickupJob {
  id: string;
  kind: "food" | "drinks";
  tableLabel: string;
  sessionId: string;
  items: RunnerJobItem[];
  ageSeconds: number;
  tone: RunnerTone;
  allergy: boolean;
}

interface ServiceJob {
  id: string;
  kind: "service";
  tableLabel: string;
  sessionId: string;
  requestId: string;
  requestKind: string;
  note: string;
  ageSeconds: number;
  tone: RunnerTone;
}

interface CashJob {
  id: string;
  kind: "cash";
  tableLabel: string;
  sessionId: string;
  intentId: string;
  guestName: string;
  billAmountMinor: number;
  ageSeconds: number;
  tone: RunnerTone;
}

interface ClearingJob {
  id: string;
  kind: "clearing";
  tableLabel: string;
  tableId: string;
  outstandingMinor: number;
  ageSeconds: number;
  tone: RunnerTone;
}

export interface RunnerCashRequest {
  intentId: string;
  sessionId: string;
  tableLabel: string;
  guestName?: string;
  billAmountMinor: number;
  createdAtMs?: number;
}

export interface DoneServiceRequest {
  id: string;
  sessionId: string;
  tableLabel: string;
  kind: string;
  completedAtMs?: number;
}

export type RunnerJob = PickupJob | ServiceJob | CashJob | ClearingJob;

const DRINK_COURSES = new Set(["drink", "drinks", "beverage"]);
const TONE_RANK: Record<RunnerTone, number> = { red: 0, orange: 1, normal: 2 };
const DONE_WINDOW_SECONDS = 15 * 60;

export function isDrinkPickup(task: { course?: string; preparationStationNameSnapshot?: string }): boolean {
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
  if (!atSeconds) return 0;
  return Math.max(0, nowSeconds - atSeconds);
}

function pickupJobs(tasks: RunnerTask[], status: "READY" | "SERVED", nowSeconds: number, orangeSeconds = 120, redSeconds = 300): PickupJob[] {
  const groups = new Map<string, PickupJob>();
  for (const task of tasks) {
    if (task.status !== status || !task.id) continue;
    if (status === "SERVED") {
      const servedAge = ageFrom(nowSeconds, task.servedAtSeconds);
      if (!task.servedAtSeconds || servedAge > DONE_WINDOW_SECONDS) continue;
    }
    const sessionId = String(task.tableSessionId ?? "").trim();
    if (!sessionId) continue;
    const kind = isDrinkPickup(task) ? "drinks" : "food";
    const stamp = status === "SERVED" ? task.servedAtSeconds : task.createdAtSeconds;
    const ageSeconds = ageFrom(nowSeconds, stamp);
    const item: RunnerJobItem = {
      taskId: task.id,
      name: String(task.nameSnapshot ?? ""),
      quantity: Number(task.quantity ?? 0),
      allergy: task.allergyFlag === true,
      guestName: task.guestDisplayName ? String(task.guestDisplayName) : null,
      guestAllergens: task.allergyFlag === true ? [...(task.guestAllergens ?? [])] : [],
    };
    const key = `${kind}:${sessionId}`;
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, {
        id: key,
        kind,
        tableLabel: String(task.tableLabel ?? ""),
        sessionId,
        items: [item],
        ageSeconds,
        tone: runnerTone(ageSeconds, orangeSeconds, redSeconds),
        allergy: item.allergy,
      });
      continue;
    }
    existing.items.push(item);
    if (ageSeconds > existing.ageSeconds) {
      existing.ageSeconds = ageSeconds;
      existing.tone = runnerTone(ageSeconds, orangeSeconds, redSeconds);
    }
    if (item.allergy) existing.allergy = true;
  }
  return [...groups.values()];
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
      billAmountMinor: Math.max(0, cash.billAmountMinor),
      ageSeconds,
      tone: tone(ageSeconds),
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
      requestKind: request.kind,
      note: request.note ?? "",
      ageSeconds,
      tone: tone(ageSeconds),
    });
  }
  for (const table of input.clearing) {
    jobs.push({
      id: `clearing:${table.id}`,
      kind: "clearing",
      tableLabel: table.label,
      tableId: table.id,
      outstandingMinor: Math.max(0, table.clearingOutstandingMinor),
      ageSeconds: 0,
      tone: table.clearingOutstandingMinor > 0 ? "red" : "normal",
    });
  }
  jobs.sort((left, right) => {
    const tone = TONE_RANK[left.tone] - TONE_RANK[right.tone];
    if (tone !== 0) return tone;
    return right.ageSeconds - left.ageSeconds;
  });
  return jobs;
}

export function recentRunnerPickups(tasks: RunnerTask[], nowSeconds: number): PickupJob[] {
  return pickupJobs(tasks, "SERVED", nowSeconds)
    .sort((left, right) => right.ageSeconds - left.ageSeconds);
}

export function recentDoneServices(requests: DoneServiceRequest[], nowSeconds: number): DoneServiceRequest[] {
  return requests.filter((request) => {
    if (!request.completedAtMs) return false;
    const age = Math.max(0, Math.floor(nowSeconds - request.completedAtMs / 1000));
    return age <= DONE_WINDOW_SECONDS;
  });
}

import { isDrinkPickup, movedFromLabel, preparationItems, storedRemake, taskHeading, type RunnerJobItem, type RunnerTask } from "./runnerJobs";

export type StationMode = "kitchen" | "bar";
export type TicketTone = "normal" | "orange" | "red";

export interface StationTask extends RunnerTask {
  tableSessionId: string;
}

export type StationTicketItem = RunnerJobItem;

export interface StationTicket {
  id: string;
  tableSessionId: string;
  tableLabel: string;
  heading: string;
  ageSeconds: number;
  tone: TicketTone;
  allergy: boolean;
  items: StationTicketItem[];
  movedFromTableId: string;
  movedFromTableLabel: string;
  remake: boolean;
  remakeReason: string;
}

export interface ReadyTable {
  id: string;
  sessionId: string;
  batchId: string;
  tableLabel: string;
  heading: string;
  summary: string;
  readyAtSeconds?: number;
  movedFromTableLabel: string;
  remake: boolean;
  tasks: Array<{ taskId: string; version: number; priorStatus: "PENDING" | "IN_PROGRESS" }>;
}

const KITCHEN_ORANGE_MINUTES = 10;
const KITCHEN_RED_MINUTES = 15;
const BAR_ORANGE_MINUTES = 4;
const BAR_RED_MINUTES = 7;

export function isBarTask(task: { course?: string; preparationStationNameSnapshot?: string }): boolean {
  return isDrinkPickup(task);
}

function onThisScreen(task: StationTask, mode: StationMode): boolean {
  return mode === "bar" ? isBarTask(task) : !isBarTask(task);
}

function toneFor(ageSeconds: number, orangeMinutes: number, redMinutes: number): TicketTone {
  if (ageSeconds >= redMinutes * 60) return "red";
  if (ageSeconds >= orangeMinutes * 60) return "orange";
  return "normal";
}

export function buildStationTickets(
  tasks: StationTask[],
  mode: StationMode,
  nowSeconds: number,
  timers: { kitchenOrange: number; kitchenRed: number; barOrange: number; barRed: number } = {
    kitchenOrange: KITCHEN_ORANGE_MINUTES,
    kitchenRed: KITCHEN_RED_MINUTES,
    barOrange: BAR_ORANGE_MINUTES,
    barRed: BAR_RED_MINUTES,
  },
): StationTicket[] {
  const active = tasks.filter((task) => !task.approvalPending && !task.approvalRejected && (task.status === "PENDING" || task.status === "IN_PROGRESS") && onThisScreen(task, mode));
  const groups = new Map<string, StationTask[]>();
  for (const task of active) {
    const heading = taskHeading(task, mode === "bar");
    const key = `${task.tableSessionId}:${heading}${task.preparationStationId ? `:${task.preparationStationId}` : ""}`;
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }
  return [...groups.entries()].map(([id, items]) => {
    const oldest = Math.min(...items.map((item) => item.eligibleAtSeconds ?? item.createdAtSeconds ?? nowSeconds));
    const ageSeconds = Math.max(0, nowSeconds - oldest);
    const lines = preparationItems(items);
    const moved = items.find((item) => movedFromLabel(item)) ?? items[0];
    const remakeTask = items.find((item) => storedRemake(item));
    return {
      id,
      tableSessionId: items[0].tableSessionId,
      tableLabel: items[0].tableLabel ?? "",
      heading: taskHeading(items[0], mode === "bar"),
      ageSeconds,
      tone: toneFor(ageSeconds, mode === "bar" ? timers.barOrange : timers.kitchenOrange, mode === "bar" ? timers.barRed : timers.kitchenRed),
      allergy: lines.some((line) => line.allergy),
      items: lines,
      movedFromTableId: moved.movedFromTableId?.trim() || "",
      movedFromTableLabel: movedFromLabel(moved),
      remake: Boolean(remakeTask),
      remakeReason: remakeTask?.remakeReason?.trim() || "",
    };
  }).sort((left, right) => Number(right.remake) - Number(left.remake) || right.ageSeconds - left.ageSeconds || left.tableLabel.localeCompare(right.tableLabel));
}

export function readyTables(tasks: StationTask[], mode: StationMode): ReadyTable[] {
  const ready = tasks.filter((task) => task.status === "READY" && !task.approvalPending && !task.approvalRejected && onThisScreen(task, mode));
  const groups = new Map<string, StationTask[]>();
  for (const task of ready) {
    const key = JSON.stringify([task.tableSessionId, taskHeading(task, mode === "bar"), task.preparationStationId, task.readyBatchId || task.orderId || task.id]);
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }
  return [...groups.entries()].map(([id, items]): ReadyTable => ({
    id,
    sessionId: items[0].tableSessionId,
    batchId: items[0].readyBatchId || "",
    tableLabel: items[0].tableLabel ?? "",
    heading: taskHeading(items[0], mode === "bar"),
    summary: items.map((item) => [item.guestDisplayName, item.nameSnapshot].filter(Boolean).join(" · ")).join(", "),
    readyAtSeconds: items[0].readyAtSeconds,
    movedFromTableLabel: movedFromLabel(items.find((item) => movedFromLabel(item)) ?? items[0]),
    remake: items.some((item) => storedRemake(item)),
    tasks: items.map((item) => ({
      taskId: item.id,
      version: item.preparationVersion ?? 0,
      priorStatus: item.priorStatus === "IN_PROGRESS" ? "IN_PROGRESS" : "PENDING",
    })),
  })).sort((a, b) => (b.readyAtSeconds ?? 0) - (a.readyAtSeconds ?? 0));
}

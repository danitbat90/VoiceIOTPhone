import { isDrinkPickup, movedFromLabel, preparationItems, remakeKey, storedRemake, taskHeading, type RunnerJobItem, type RunnerTask } from "./runnerJobs";

export type StationMode = "kitchen" | "bar";
export type TicketTone = "normal" | "orange" | "red";
export type DrinkTiming = "NOW" | "WITH_STARTERS" | "WITH_MAINS";

export interface StationTask extends RunnerTask {
  tableSessionId: string;
  originalTiming?: string;
  serviceCourse?: string;
  serviceOrderId?: string;
  serviceParticipantId?: string;
}

export type StationTicketItem = RunnerJobItem;

export interface StationTicket {
  id: string;
  tableSessionId: string;
  tableLabel: string;
  heading: string;
  stationName: string;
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
const DRINK_COURSES = new Set(["drink", "drinks", "beverage"]);
const FOOD_COURSES = new Set(["starter", "starters", "main", "mains", "dessert", "desserts"]);
const ACTIONABLE = new Set(["PENDING", "IN_PROGRESS"]);
const COURSE_GATES = new Set(["WITH_STARTERS", "WITH_MAINS"]);

export function recordedDrinkTiming(task: {
  originalTiming?: string; serviceTiming?: string; releaseAt?: string;
}): DrinkTiming {
  for (const value of [task.originalTiming, task.serviceTiming, task.releaseAt]) {
    const timing = String(value ?? "").trim();
    if (timing === "NOW" || timing === "WITH_STARTERS" || timing === "WITH_MAINS") return timing;
  }
  return "NOW";
}

function courseKey(task: { course?: string }): string {
  return String(task.course ?? "").trim().toLowerCase();
}

export function isBarTask(task: {
  isDrink?: boolean; course?: string; preparationStationNameSnapshot?: string;
}): boolean {
  if (task.isDrink === true) return true;
  if (DRINK_COURSES.has(courseKey(task))) return true;
  if (task.isDrink === false || FOOD_COURSES.has(courseKey(task))) return false;
  return isDrinkPickup(task);
}

function heldForCourse(task: StationTask): boolean {
  return COURSE_GATES.has(String(task.releaseAt ?? "").trim());
}

function actionable(task: StationTask): boolean {
  return ACTIONABLE.has(String(task.status ?? ""))
    && !task.approvalPending
    && !task.approvalRejected;
}

function isBarStationName(name?: string): boolean {
  const station = String(name ?? "").trim();
  return Boolean(station) && isDrinkPickup({ preparationStationNameSnapshot: station });
}

function routedToWrongStation(task: StationTask, mode: StationMode): boolean {
  const station = String(task.preparationStationNameSnapshot ?? "").trim();
  if (!station) return false;
  const barStation = isBarStationName(station);
  return mode === "bar" ? !barStation : barStation;
}

function onThisScreen(task: StationTask, mode: StationMode): boolean {
  if (routedToWrongStation(task, mode)) return false;
  return mode === "bar" ? isBarTask(task) : !isBarTask(task);
}

function ticketHeading(task: StationTask, mode: StationMode): string {
  return mode === "bar" ? recordedDrinkTiming(task) : taskHeading(task, false);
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
  const active = tasks.filter((task) => actionable(task) && onThisScreen(task, mode)
    && (mode !== "bar" || !heldForCourse(task)));
  const groups = new Map<string, StationTask[]>();
  for (const task of active) {
    const heading = ticketHeading(task, mode);
    const remake = remakeKey(task);
    const key = `${task.tableSessionId}:${heading}${task.preparationStationId ? `:${task.preparationStationId}` : ""}${remake ? `:${remake}` : ""}`;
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
      heading: ticketHeading(items[0], mode),
      stationName: String(items[0].preparationStationNameSnapshot ?? "").trim(),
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
    // Bar cards group by table and recorded timing, including later rounds.
    // Kitchen recall still keeps each ready tap, round and course distinct.
    const round = task.readyBatchId || (mode === "bar" ? "" : task.orderId || task.id);
    const remake = task.readyBatchId ? "" : remakeKey(task);
    const key = JSON.stringify([task.tableSessionId, ticketHeading(task, mode), task.preparationStationId, round,
      ...(remake ? [remake] : [])]);
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }
  return [...groups.entries()].map(([id, items]): ReadyTable => ({
    id,
    sessionId: items[0].tableSessionId,
    batchId: items[0].readyBatchId || "",
    tableLabel: items[0].tableLabel ?? "",
    heading: ticketHeading(items[0], mode),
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

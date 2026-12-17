import { isDrinkPickup } from "./runnerJobs";

export type StationMode = "kitchen" | "bar";
export type TicketTone = "normal" | "orange" | "red";

export interface StationTask {
  id: string;
  status?: string;
  tableSessionId: string;
  tableLabel?: string;
  course?: string;
  releaseAt?: string;
  serviceTiming?: string;
  nameSnapshot?: string;
  quantity?: number;
  notes?: string;
  allergyFlag?: boolean;
  guestAllergens?: string[];
  allergyText?: string;
  guestDisplayName?: string | null;
  approvedByName?: string | null;
  preparationStationNameSnapshot?: string;
  createdAtSeconds?: number;
  priorStatus?: string;
}

export interface StationTicketItem {
  taskId: string;
  quantity: number;
  name: string;
  notes: string;
  guestAllergens: string[];
  allergyText?: string;
}

export interface StationTicket {
  id: string;
  tableSessionId: string;
  tableLabel: string;
  heading: string;
  ageSeconds: number;
  tone: TicketTone;
  allergy: boolean;
  allergyAllergens: string[];
  guestName: string | null;
  approvedByName: string | null;
  items: StationTicketItem[];
}

export interface ReadyTable {
  id: string;
  tableLabel: string;
  tasks: Array<{ taskId: string; priorStatus: "PENDING" | "IN_PROGRESS" }>;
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

function courseHeading(task: StationTask): string {
  const course = String(task.course ?? "").toLowerCase();
  if (course === "starter" || course === "starters") return "starter";
  if (course === "dessert" || course === "desserts") return "dessert";
  return "main";
}

function timingHeading(task: StationTask): string {
  const timing = task.serviceTiming || task.releaseAt || "NOW";
  if (timing === "WITH_STARTERS" || timing === "WITH_MAINS") return timing;
  return "NOW";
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
  assignedStation = false,
): StationTicket[] {
  const active = tasks.filter((task) => (task.status === "PENDING" || task.status === "IN_PROGRESS") && (assignedStation || onThisScreen(task, mode)));
  const groups = new Map<string, StationTask[]>();
  for (const task of active) {
    const heading = mode === "bar" ? timingHeading(task) : courseHeading(task);
    const key = `${task.tableSessionId}:${heading}`;
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }
  return [...groups.entries()].map(([id, items]) => {
    const oldest = Math.min(...items.map((item) => item.createdAtSeconds ?? nowSeconds));
    const ageSeconds = Math.max(0, nowSeconds - oldest);
    const flagged = items.find((item) => item.allergyFlag === true);
    const allergyAllergens = [...new Set(items.filter((item) => item.allergyFlag === true).flatMap((item) => item.guestAllergens ?? []))];
    return {
      id,
      tableSessionId: items[0].tableSessionId,
      tableLabel: items[0].tableLabel ?? "",
      heading: mode === "bar" ? timingHeading(items[0]) : courseHeading(items[0]),
      ageSeconds,
      tone: toneFor(ageSeconds, mode === "bar" ? timers.barOrange : timers.kitchenOrange, mode === "bar" ? timers.barRed : timers.kitchenRed),
      allergy: Boolean(flagged),
      allergyAllergens,
      guestName: flagged?.guestDisplayName ?? null,
      approvedByName: flagged?.approvedByName ?? null,
      items: items.map((item) => ({
        taskId: item.id,
        quantity: Number(item.quantity ?? 0),
        name: String(item.nameSnapshot ?? ""),
        notes: String(item.notes ?? ""),
        guestAllergens: item.allergyFlag === true ? [...(item.guestAllergens ?? [])] : [],
        ...(item.allergyFlag && item.allergyText ? { allergyText: item.allergyText } : {}),
      })),
    };
  }).sort((left, right) => right.ageSeconds - left.ageSeconds || left.tableLabel.localeCompare(right.tableLabel));
}

export function readyTables(tasks: StationTask[], mode: StationMode, assignedStation = false): ReadyTable[] {
  const ready = tasks.filter((task) => task.status === "READY" && (assignedStation || onThisScreen(task, mode)));
  const groups = new Map<string, StationTask[]>();
  for (const task of ready) groups.set(task.tableSessionId, [...(groups.get(task.tableSessionId) ?? []), task]);
  return [...groups.entries()].map(([id, items]) => ({
    id,
    tableLabel: items[0].tableLabel ?? "",
    tasks: items.map((item) => ({
      taskId: item.id,
      priorStatus: item.priorStatus === "IN_PROGRESS" ? "IN_PROGRESS" : "PENDING",
    })),
  }));
}

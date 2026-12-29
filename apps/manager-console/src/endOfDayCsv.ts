export interface CashRevision {
  revision: number;
  expectedCashMinor: number | null;
  countedMinor: number;
  varianceMinor: number | null;
  note: string;
  managerName: string;
  updatedAtMs: number | null;
}

export interface Adjustment {
  kind: "VOID" | "COMP" | "REMAKE" | "SEAT" | "TABLE" | "REVERSAL" | "REJECTED";
  charge?: "UNDECIDED" | "NONE" | "ONCE" | "TWICE" | null;
  managerName: string | null;
  reason: string | null;
  subject: string | null;
  amountMinor: number | null;
  atMs: number;
}

export interface EndOfDayNumbers {
  restaurantId?: string;
  branchId?: string;
  date: string;
  shift: string;
  timeZone: string;
  startMs?: number;
  endMs?: number;
  dayCutoff?: string | null;
  salesMinor: number;
  vatMinor: number;
  gaiaMinor: number;
  payplusMinor?: number;
  historicalCardMinor?: number;
  cashMinor: number;
  unclassifiedMinor: number;
  tableCount: number;
  guestCount: number;
  averagePerGuestMinor: number | null;
  expectedCashMinor: number;
  countedMinor: number | null;
  varianceMinor: number | null;
  dishes: Array<{ name: string; quantity: number; amountMinor: number }>;
  incompleteAllocation?: boolean;
  cashHistory?: CashRevision[];
  adjustments?: Adjustment[];
  outOfStockRecorded?: boolean;
  outOfStock?: Array<{ name: string | null; atMs: number }>;
}

function shekels(minor: number | null): string {
  return minor === null ? "" : (minor / 100).toFixed(2);
}

function instant(value?: number | null) {
  return value == null ? "" : new Date(value).toISOString();
}

function cell(value: string | number | null): string {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll("\"", "\"\"")}"` : text;
}

function literal(value: string | null) {
  return value && /^(?:\s*[=+@-]|[\t\r\n])/.test(value) ? `'${value}` : value;
}

export function endOfDayCsv(report: EndOfDayNumbers): string {
  const rows = [
    ["restaurant", literal(report.restaurantId ?? "")],
    ["branch", literal(report.branchId ?? "")],
    ["date", report.date],
    ["shift", report.shift],
    ["timeZone", report.timeZone],
    ["dayCutoff", report.dayCutoff || "00:00"],
    ["startInclusive", instant(report.startMs)],
    ["endExclusive", instant(report.endMs)],
    ["sales", shekels(report.salesMinor)],
    ["vatIncluded", shekels(report.vatMinor)],
    ...(report.payplusMinor ? [["payplus", shekels(report.payplusMinor)]] : []),
    ...(report.historicalCardMinor ? [["historicalCard", shekels(report.historicalCardMinor)]] : []),
    ["cash", shekels(report.cashMinor)],
    ["itemAttribution", report.incompleteAllocation ? "incomplete" : "complete"],
    ["tables", report.tableCount],
    ["guests", report.guestCount],
    ["averagePerGuest", report.averagePerGuestMinor === null ? "" : shekels(report.averagePerGuestMinor)],
    ["expectedCash", shekels(report.expectedCashMinor)],
    ["countedCash", report.countedMinor === null ? "" : shekels(report.countedMinor)],
    ["variance", report.varianceMinor === null ? "" : shekels(report.varianceMinor)],
    [],
    ["dish", "quantity", "amount"],
    ...report.dishes.map((dish) => [literal(dish.name), dish.quantity, shekels(dish.amountMinor)]),
    [],
    ["cashRevision", "recordedAt", "manager", "expected", "counted", "variance", "note"],
    ...(report.cashHistory ?? []).map((row) => [row.revision, instant(row.updatedAtMs), literal(row.managerName),
      shekels(row.expectedCashMinor), shekels(row.countedMinor), shekels(row.varianceMinor), literal(row.note)]),
    [],
    ["exception", "recordedAt", "subject", "manager", "reason", "impact", "charge"],
    ...(report.adjustments ?? []).map((row) => [row.kind, instant(row.atMs), literal(row.subject),
      literal(row.managerName), literal(row.reason), row.amountMinor === null ? "unavailable" : shekels(row.amountMinor), row.charge ?? ""]),
    [],
    ["outOfStock", report.outOfStockRecorded ? "recordedAt" : "unavailable"],
    ...(report.outOfStock ?? []).map((row) => [literal(row.name), instant(row.atMs)]),
  ];
  return rows.map((row) => row.map((value) => cell(value)).join(",")).join("\n");
}

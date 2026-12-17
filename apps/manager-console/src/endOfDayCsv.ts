export interface EndOfDayNumbers {
  date: string;
  shift: string;
  timeZone: string;
  salesMinor: number;
  vatMinor: number;
  gaiaMinor: number;
  cashMinor: number;
  unclassifiedMinor: number;
  refundMinor: number;
  tableCount: number;
  guestCount: number;
  averagePerGuestMinor: number | null;
  expectedCashMinor: number;
  countedMinor: number | null;
  varianceMinor: number | null;
  dishes: Array<{ name: string; quantity: number; amountMinor: number }>;
}

function shekels(minor: number): string {
  return (minor / 100).toFixed(2);
}

function cell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll("\"", "\"\"")}"` : text;
}

export function endOfDayCsv(report: EndOfDayNumbers): string {
  const rows = [
    ["date", report.date],
    ["shift", report.shift],
    ["timeZone", report.timeZone],
    ["sales", shekels(report.salesMinor)],
    ["vatIncluded", shekels(report.vatMinor)],
    ["externalCardTerminal", shekels(report.gaiaMinor)],
    ["cash", shekels(report.cashMinor)],
    ["otherRecorded", shekels(report.unclassifiedMinor)],
    ["refunds", shekels(report.refundMinor)],
    ["tables", report.tableCount],
    ["guests", report.guestCount],
    ["averagePerGuest", report.averagePerGuestMinor === null ? "" : shekels(report.averagePerGuestMinor)],
    ["expectedCash", shekels(report.expectedCashMinor)],
    ["countedCash", report.countedMinor === null ? "" : shekels(report.countedMinor)],
    ["variance", report.varianceMinor === null ? "" : shekels(report.varianceMinor)],
    [],
    ["dish", "quantity", "amount"],
    ...report.dishes.map((dish) => [dish.name, dish.quantity, shekels(dish.amountMinor)]),
  ];
  return rows.map((row) => row.map((value) => cell(value)).join(",")).join("\n");
}

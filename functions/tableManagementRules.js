const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

export function canonicalTableLabel(label) {
  return typeof label === "string" ? label.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase() : "";
}

export function parseManagedTableSettings(input) {
  const label = typeof input?.label === "string" ? input.label.trim().replace(/\s+/gu, " ") : "";
  if (!label || label.length > 24 || !canonicalTableLabel(label)
    || [...label].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
    fail("invalid-argument", "Table number must contain 1 to 24 characters.");
  }
  if (!Number.isInteger(input.seats) || input.seats < 1 || input.seats > 40) fail("invalid-argument", "Invalid number of seats.");
  if (!["ROUND", "SQUARE", "RECTANGLE"].includes(input.tableShape) || !["SMALL", "MEDIUM", "LARGE"].includes(input.tableSize)) {
    fail("invalid-argument", "Invalid table shape or size.");
  }
  return { label, seats: input.seats, tableShape: input.tableShape, tableSize: input.tableSize };
}

export function canManageTableStructure(table) {
  return !table.activeTableSessionId && !table.clearingSessionId && (table.seatingStatus ?? "FREE") === "FREE"
    && (table.clearingOutstandingMinor ?? 0) === 0;
}

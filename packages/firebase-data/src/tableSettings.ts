import type { TableArea, TableSettings, TableShape, TableSize } from "./types";

export function tableShapeOf(value: unknown): TableShape {
  return value === "SQUARE" || value === "RECTANGLE" ? value : "ROUND";
}

export function tableSizeOf(value: unknown): TableSize {
  return value === "SMALL" || value === "LARGE" ? value : "MEDIUM";
}

export function tableSeatsOf(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 40 ? value : null;
}

export function validateTableSettings(input: TableSettings): TableSettings {
  const label = input.label.trim();
  if (!label || label.length > 24) throw new Error("Table label must contain 1 to 24 characters.");
  if (tableSeatsOf(input.seats) === null) throw new Error("Table seats must be a whole number from 1 to 40.");
  if (tableShapeOf(input.tableShape) !== input.tableShape || tableSizeOf(input.tableSize) !== input.tableSize) {
    throw new Error("Invalid table shape or size.");
  }
  return { label, seats: input.seats, tableShape: input.tableShape, tableSize: input.tableSize };
}

export function normalizeTableArea(value: unknown): TableArea | null {
  if (value === "INSIDE" || value === "PATIO") return value;
  if (typeof value === "string" && /^CUSTOM:[^\r\n]{1,40}$/.test(value) && value.slice(7).trim() === value.slice(7)) return value as TableArea;
  return null;
}

export function customTableArea(name: string): TableArea | null {
  const label = name.trim().replace(/\s+/g, " ");
  return normalizeTableArea(`CUSTOM:${label}`);
}

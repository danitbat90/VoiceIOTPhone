export const STATION_TYPES = ["KITCHEN", "BAR"];

/** The type stored on a preparation station, or null for a legacy untyped station. */
export function storedStationType(value) {
  return STATION_TYPES.includes(value) ? value : null;
}

/**
 * Legacy stations created before `stationType` existed keep the board they were shown on:
 * Bar when the station name contains the word "bar" or "בר", otherwise Kitchen.
 * Must match `legacyStationType` in `apps/manager-console/src/stationTickets.ts`.
 */
export function legacyStationType(name) {
  const station = String(name ?? "").trim();
  return /(?:^|\s)bar(?:\b|$)/i.test(station) || /(?:^|\s)בר(?:$|\s)/.test(station) ? "BAR" : "KITCHEN";
}

export function effectiveStationType(station) {
  return storedStationType(station?.stationType) ?? legacyStationType(station?.name);
}

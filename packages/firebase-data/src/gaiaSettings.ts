export interface StationTimers {
  kitchenOrange: number;
  kitchenRed: number;
  barOrange: number;
  barRed: number;
  runnersOrange: number;
  runnersRed: number;
}

export interface ShiftHours {
  morningStart: string;
  morningEnd: string;
  dinnerStart: string;
  dinnerEnd: string;
}

export interface ServiceButtonSettings {
  WATER: boolean;
  NAPKINS: boolean;
  CUTLERY: boolean;
  HIGH_CHAIR: boolean;
  TAKEAWAY: boolean;
  STAFF: boolean;
}

export interface RestaurantInfoSettings {
  wifi: string;
  toilets: string;
  openingHours: string;
  kosher: string;
  parking: string;
}

export const DEFAULT_STATION_TIMERS: StationTimers = {
  kitchenOrange: 10,
  kitchenRed: 15,
  barOrange: 4,
  barRed: 7,
  runnersOrange: 2,
  runnersRed: 5,
};

export const DEFAULT_SERVICE_BUTTONS: ServiceButtonSettings = {
  WATER: true,
  NAPKINS: true,
  CUTLERY: true,
  HIGH_CHAIR: true,
  TAKEAWAY: true,
  STAFF: true,
};

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const INFO_MAX = 200;

export function isValidTimeZone(value: string): boolean {
  try {
    Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function readStationTimers(value: unknown): StationTimers {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const timers = { ...DEFAULT_STATION_TIMERS };
  (Object.keys(timers) as Array<keyof StationTimers>).forEach((key) => {
    const minutes = Number(source[key]);
    if (Number.isInteger(minutes) && minutes >= 1 && minutes <= 180) timers[key] = minutes;
  });
  if (timers.kitchenOrange >= timers.kitchenRed) return { ...DEFAULT_STATION_TIMERS };
  if (timers.barOrange >= timers.barRed) return { ...DEFAULT_STATION_TIMERS };
  if (timers.runnersOrange >= timers.runnersRed) return { ...DEFAULT_STATION_TIMERS };
  return timers;
}

export function readDayCutoff(value: unknown): string | null {
  if (value == null || value === "") return null;
  const clock = String(value);
  if (!CLOCK.test(clock)) throw new Error("The end-of-day cutoff must be HH:MM.");
  return clock;
}

export function readShiftHours(value: unknown): ShiftHours | null {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : null;
  if (!source) return null;
  const hours = {
    morningStart: String(source.morningStart ?? ""),
    morningEnd: String(source.morningEnd ?? ""),
    dinnerStart: String(source.dinnerStart ?? ""),
    dinnerEnd: String(source.dinnerEnd ?? ""),
  };
  const clocks = [hours.morningStart, hours.morningEnd, hours.dinnerStart, hours.dinnerEnd];
  if (clocks.every((clock) => clock === "")) return null;
  if (clocks.some((clock) => !CLOCK.test(clock))) throw new Error("Shift hours must be HH:MM.");
  if (hours.morningStart === hours.morningEnd || hours.dinnerStart === hours.dinnerEnd) {
    throw new Error("A shift needs a start and a different end.");
  }
  return hours;
}

export function readServiceButtons(value: unknown): ServiceButtonSettings {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return {
    WATER: source.WATER !== false,
    NAPKINS: source.NAPKINS !== false,
    CUTLERY: source.CUTLERY !== false,
    HIGH_CHAIR: source.HIGH_CHAIR !== false,
    TAKEAWAY: source.TAKEAWAY !== false,
    STAFF: source.STAFF !== false,
  };
}

export function readRestaurantInfo(value: unknown): RestaurantInfoSettings {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const info = {
    wifi: String(source.wifi ?? "").trim(),
    toilets: String(source.toilets ?? "").trim(),
    openingHours: String(source.openingHours ?? "").trim(),
    kosher: String(source.kosher ?? "").trim(),
    parking: String(source.parking ?? "").trim(),
  };
  if (Object.values(info).some((text) => text.length > INFO_MAX)) throw new Error("Restaurant info is too long.");
  return info;
}

export function assertGaiaSettingsPatch(patch: {
  timezone?: string;
  approvalReminderMinutes?: number;
  shiftHours?: ShiftHours | null;
  dayCutoff?: string | null;
  stationTimers?: StationTimers;
  restaurantInfo?: RestaurantInfoSettings;
}): void {
  if (patch.timezone !== undefined && !isValidTimeZone(patch.timezone)) throw new Error("Timezone is not valid.");
  if (patch.approvalReminderMinutes !== undefined) {
    const minutes = patch.approvalReminderMinutes;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) throw new Error("The approval reminder must be 1 to 180 minutes.");
  }
  if (patch.shiftHours) readShiftHours(patch.shiftHours);
  if (patch.dayCutoff !== undefined && patch.dayCutoff !== null) readDayCutoff(patch.dayCutoff);
  if (patch.stationTimers) {
    const timers = readStationTimers(patch.stationTimers);
    const keys = Object.keys(DEFAULT_STATION_TIMERS) as Array<keyof StationTimers>;
    if (keys.some((key) => timers[key] !== patch.stationTimers?.[key])) throw new Error("Station timers must be whole minutes, with orange before red.");
  }
  if (patch.restaurantInfo) readRestaurantInfo(patch.restaurantInfo);
}

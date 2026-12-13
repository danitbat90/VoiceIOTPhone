import { describe, expect, it } from "vitest";
import { assertGaiaSettingsPatch, readDayCutoff, readShiftHours, readStationTimers } from "./gaiaSettings";

describe("restaurant settings", () => {
  it("uses the specified timer defaults and rejects an orange threshold after red", () => {
    expect(readStationTimers(undefined)).toEqual({
      kitchenOrange: 10,
      kitchenRed: 15,
      barOrange: 4,
      barRed: 7,
      runnersOrange: 2,
      runnersRed: 5,
    });
    expect(() => assertGaiaSettingsPatch({
      stationTimers: { kitchenOrange: 15, kitchenRed: 10, barOrange: 4, barRed: 7, runnersOrange: 2, runnersRed: 5 },
    })).toThrow(/orange before red/);
  });

  it("keeps shift hours empty until all four clocks are saved", () => {
    expect(readShiftHours(undefined)).toBeNull();
    expect(readShiftHours({ morningStart: "", morningEnd: "", dinnerStart: "", dinnerEnd: "" })).toBeNull();
    expect(readShiftHours({ morningStart: "06:00", morningEnd: "16:00", dinnerStart: "16:00", dinnerEnd: "23:00" })).toEqual({
      morningStart: "06:00",
      morningEnd: "16:00",
      dinnerStart: "16:00",
      dinnerEnd: "23:00",
    });
    expect(() => readShiftHours({ morningStart: "06:00", morningEnd: "", dinnerStart: "", dinnerEnd: "" })).toThrow(/HH:MM/);
    expect(readDayCutoff("")).toBeNull();
    expect(readDayCutoff("04:00")).toBe("04:00");
    expect(() => readDayCutoff("4am")).toThrow(/HH:MM/);
    expect(() => assertGaiaSettingsPatch({ timezone: "Not/A Zone" })).toThrow(/Timezone/);
    expect(() => assertGaiaSettingsPatch({ timezone: "Asia/Jerusalem" })).not.toThrow();
  });
});

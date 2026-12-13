import { describe, expect, it } from "vitest";
import { endOfDayCsv } from "./endOfDayCsv";

describe("end of day spreadsheet", () => {
  it("exports the server totals and leaves an empty cash count blank", () => {
    const csv = endOfDayCsv({
      date: "2026-11-24",
      shift: "ALL",
      timeZone: "UTC",
      salesMinor: 5500,
      vatMinor: 839,
      gaiaMinor: 3500,
      cashMinor: 2000,
      unclassifiedMinor: 0,
      refundMinor: 0,
      tableCount: 2,
      guestCount: 3,
      averagePerGuestMinor: 1833,
      expectedCashMinor: 2000,
      countedMinor: null,
      varianceMinor: null,
      dishes: [{ name: "Sea bass", quantity: 1, amountMinor: 1200 }],
    });
    expect(csv).toContain("sales,55.00");
    expect(csv).toContain("cash,20.00");
    expect(csv).toContain("countedCash,");
    expect(csv).toContain("Sea bass,1,12.00");
  });
});

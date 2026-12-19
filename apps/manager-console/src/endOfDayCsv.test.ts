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
    expect(csv).not.toMatch(/terminal|refund|tabit/i);
  });

  it("exports scoped, signed and attributed corrections without interpreting text as formulas", () => {
    const csv = endOfDayCsv({
      date: "2026-11-24", shift: "DINNER", timeZone: "UTC", dayCutoff: "04:00",
      startMs: Date.parse("2026-11-24T16:00Z"), endMs: Date.parse("2026-11-25T01:00Z"),
      salesMinor: 3200, vatMinor: 488, cashMinor: 3200, gaiaMinor: 0, unclassifiedMinor: 0,
      tableCount: 1, guestCount: 1, averagePerGuestMinor: 3200, expectedCashMinor: 3200,
      countedMinor: 3100, varianceMinor: -100, dishes: [{ name: "=SUM(A1)", quantity: 1, amountMinor: 3200 }],
      cashHistory: [{ revision: 1, managerName: "Noa", note: " @note", updatedAtMs: 0, countedMinor: 3100,
        expectedCashMinor: 3200, varianceMinor: -100 }],
      adjustments: [{ kind: "VOID", subject: "Soup", managerName: "Noa", reason: 'wrong, "dish"', amountMinor: -1250, atMs: 0 }],
      outOfStockRecorded: true, outOfStock: [{ name: "Tea", atMs: 0 }],
    });
    expect(csv).toContain("endExclusive,2026-11-25T01:00:00.000Z");
    expect(csv).toContain("Noa,32.00,31.00,-1.00,' @note");
    expect(csv).toContain("'=SUM(A1),1,32.00");
    expect(csv).toContain('Soup,Noa,"wrong, ""dish""",-12.50');
    expect(csv).toContain("Tea,1970-01-01T00:00:00.000Z");
    expect(csv).not.toMatch(/card|refund|tabit/i);
  });
});

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  isActivePreparationTask, LIVE_PREPARATION_STATUSES, STATION_PREPARATION_STATUSES, SERVED_HISTORY_REFRESH_SECONDS, SERVED_HISTORY_SECONDS,
  showsAllergyIndicator, UNDECIDED_REMAKE_STATUSES,
} from "./preparationTasks";
import { recentRunnerPickups } from "./runnerJobs";

describe("preparation task visibility", () => {
  it("hides held tasks and shows an allergy indicator only after release", () => {
    expect(isActivePreparationTask("HELD")).toBe(false);
    expect(isActivePreparationTask("CANCELLED")).toBe(false);
    expect(isActivePreparationTask("SERVED")).toBe(false);
    expect(isActivePreparationTask("PENDING")).toBe(true);
    expect(showsAllergyIndicator({ status: "HELD", allergyFlag: true })).toBe(false);
    expect(showsAllergyIndicator({ status: "PENDING", allergyFlag: true })).toBe(true);
    expect(showsAllergyIndicator({ status: "IN_PROGRESS", allergyFlag: true })).toBe(true);
    expect(showsAllergyIndicator({ status: "PENDING", allergyFlag: false })).toBe(false);
    expect(showsAllergyIndicator({ status: "PENDING" })).toBe(false);
    expect(showsAllergyIndicator({ status: "READY", allergyFlag: true })).toBe(true);
  });
});

describe("IMP-56 preparation query scope", () => {
  it("keeps unfinished work live and excludes completed and cancelled tasks", () => {
    expect(STATION_PREPARATION_STATUSES).toEqual(["PENDING", "IN_PROGRESS", "READY"]);
    expect(LIVE_PREPARATION_STATUSES).toEqual(["HELD", "PENDING", "IN_PROGRESS", "READY"]);
    expect(UNDECIDED_REMAKE_STATUSES).toEqual([...LIVE_PREPARATION_STATUSES, "SERVED"]);
    expect(UNDECIDED_REMAKE_STATUSES).not.toContain("CANCELLED");
  });

  it("matches served history to the Runner Done window", () => {
    const now = 1_700_000_000;
    const at = (age: number) => recentRunnerPickups([{ id: "t", status: "SERVED", tableSessionId: "s", servedAtSeconds: now - age }], now);
    expect(SERVED_HISTORY_SECONDS).toBe(15 * 60);
    expect(at(SERVED_HISTORY_SECONDS)).toHaveLength(1);
    expect(at(SERVED_HISTORY_SECONDS + 1)).toHaveLength(0);
    expect(SERVED_HISTORY_REFRESH_SECONDS).toBeLessThan(SERVED_HISTORY_SECONDS);
  });

  it("declares a composite index for each bounded preparation query", () => {
    const file = resolve(__dirname, "../../../firestore.indexes.json");
    const { indexes } = JSON.parse(readFileSync(file, "utf8")) as { indexes: Array<{ collectionGroup: string; fields: Array<{ fieldPath: string }> }> };
    const declared = indexes.filter((index) => index.collectionGroup === "preparationTasks")
      .map((index) => index.fields.map((field) => field.fieldPath).join(","));
    const station = "restaurantId,branchId,preparationStationId";
    expect(declared).toEqual(expect.arrayContaining([
      `${station},status`,
      `${station},status,servedAt`,
      `${station},approvalPending,primaryComponent,status`,
      "restaurantId,branchId,remake,primaryComponent,remakeCharge,status",
    ]));
  });
});

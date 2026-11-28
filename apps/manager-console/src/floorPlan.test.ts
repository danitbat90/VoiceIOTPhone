import { describe, expect, it } from "vitest";
import { changedFloorPlacements, positionFromPointer } from "./floorPlan";

describe("floor plan editing", () => {
  it("clamps a pointer to the map and ignores a pointer outside it", () => {
    const rect = { left: 10, top: 20, width: 200, height: 100 };
    expect(positionFromPointer(110, 70, rect)).toEqual({ posX: 50, posY: 50 });
    expect(positionFromPointer(10, 20, rect)).toEqual({ posX: 0, posY: 0 });
    expect(positionFromPointer(210, 120, rect)).toEqual({ posX: 100, posY: 100 });
    expect(positionFromPointer(9, 70, rect)).toBeNull();
    expect(positionFromPointer(110, 121, rect)).toBeNull();
    expect(positionFromPointer(110, 70, { left: 0, top: 0, width: 0, height: 100 })).toBeNull();
  });

  it("lists only layout fields that changed", () => {
    const tables = [
      { id: "table-b", area: "INSIDE" as const, posX: 10, posY: 20 },
      { id: "table-a", area: null, posX: null, posY: null },
    ];
    expect(changedFloorPlacements(tables, {
      "table-b": { area: "INSIDE", posX: 10, posY: 20 },
      "table-a": { area: null, posX: null, posY: null },
    })).toEqual([]);
    expect(changedFloorPlacements(tables, {
      "table-b": { area: "PATIO", posX: 40, posY: 50 },
      "table-a": { area: "INSIDE", posX: null, posY: null },
    })).toEqual([
      { tableId: "table-a", area: "INSIDE", posX: null, posY: null },
      { tableId: "table-b", area: "PATIO", posX: 40, posY: 50 },
    ]);
  });
});

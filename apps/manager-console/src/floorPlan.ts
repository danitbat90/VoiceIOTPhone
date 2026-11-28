import type { FloorPlanTableUpdate, TableArea } from "@voice-iot-waiter/firebase-data";

export interface FloorDraft {
  area: TableArea | null;
  posX: number | null;
  posY: number | null;
}

export interface MapRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function draftsFromTables(tables: Array<{ id: string; area: TableArea | null; posX: number | null; posY: number | null }>): Record<string, FloorDraft> {
  const drafts: Record<string, FloorDraft> = {};
  for (const table of tables) {
    drafts[table.id] = { area: table.area, posX: table.posX, posY: table.posY };
  }
  return drafts;
}

export function changedFloorPlacements(
  tables: Array<{ id: string; area: TableArea | null; posX: number | null; posY: number | null }>,
  drafts: Record<string, FloorDraft>,
): FloorPlanTableUpdate[] {
  const changes: FloorPlanTableUpdate[] = [];
  for (const table of tables) {
    const draft = drafts[table.id];
    if (!draft) continue;
    if (draft.area === table.area && draft.posX === table.posX && draft.posY === table.posY) continue;
    changes.push({ tableId: table.id, area: draft.area, posX: draft.posX, posY: draft.posY });
  }
  changes.sort((left, right) => left.tableId.localeCompare(right.tableId));
  return changes;
}

/** Pointer position as a 0–100 percentage of the floor map, or null when the pointer is outside it. */
export function positionFromPointer(clientX: number, clientY: number, rect: MapRect): { posX: number; posY: number } | null {
  if (rect.width < 1 || rect.height < 1) return null;
  if (clientX < rect.left || clientY < rect.top || clientX > rect.left + rect.width || clientY > rect.top + rect.height) return null;
  const posX = Math.round(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)) * 10) / 10;
  const posY = Math.round(Math.min(100, Math.max(0, ((clientY - rect.top) / rect.height) * 100)) * 10) / 10;
  return { posX, posY };
}

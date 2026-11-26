import type { VoiceDishPreview } from "./contracts";

export type DishPreviewDecision =
  | { action: "show"; preview: VoiceDishPreview }
  | { action: "clear" }
  | { action: "ignore" };

function menuIdentity(item: Record<string, unknown>): { menuItemId: string; name: string } | null {
  const menuItemId = String(item.menuItemId ?? item.id ?? "").trim();
  const name = String(item.name ?? "").trim();
  if (!menuItemId || !name) return null;
  return { menuItemId, name };
}

function previewFromItem(item: Record<string, unknown>): VoiceDishPreview | null {
  const identity = menuIdentity(item);
  if (!identity) return null;
  const imageUrl = String(item.imageUrl ?? "").trim();
  if (!/^https?:\/\//i.test(imageUrl)) return null;
  return { ...identity, imageUrl };
}

/** Decide whether Live Voice should show, clear, or keep the table dish photo. */
export function dishPreviewDecisionFromVoiceTool(name: string, result: unknown): DishPreviewDecision {
  if (name !== "search_menu" && name !== "search_menu_with_details" && name !== "get_menu_item") {
    return { action: "ignore" };
  }
  if (!result || typeof result !== "object") return { action: "clear" };
  const data = result as Record<string, unknown>;

  if (name === "get_menu_item") {
    if (data.found !== true || !data.item || typeof data.item !== "object") return { action: "clear" };
    const preview = previewFromItem(data.item as Record<string, unknown>);
    return preview ? { action: "show", preview } : { action: "clear" };
  }

  if (name === "search_menu_with_details") {
    const details = Array.isArray(data.details) ? data.details : [];
    const topDetail = details.find((row) => row && typeof row === "object") as Record<string, unknown> | undefined;
    if (topDetail && menuIdentity(topDetail)) {
      const detailPreview = previewFromItem(topDetail);
      return detailPreview ? { action: "show", preview: detailPreview } : { action: "clear" };
    }
  }

  const results = Array.isArray(data.results) ? data.results : [];
  const top = results.find((row) => row && typeof row === "object") as Record<string, unknown> | undefined;
  if (!top || !menuIdentity(top)) return { action: "clear" };
  // Only the top ranked dish may appear. Never borrow a later result's photo.
  const preview = previewFromItem(top);
  return preview ? { action: "show", preview } : { action: "clear" };
}

/** @deprecated Prefer dishPreviewDecisionFromVoiceTool. */
export function dishPreviewFromVoiceTool(name: string, result: unknown): VoiceDishPreview | null {
  const decision = dishPreviewDecisionFromVoiceTool(name, result);
  return decision.action === "show" ? decision.preview : null;
}

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const MENU_IMAGE_OVERRIDES_PATH = resolve(root, ".run", "menu-image-overrides.json");
const ITEM_ID = /^[A-Za-z0-9_-]{1,200}$/;

export function sanitizeMenuImageUrl(value) {
  const imageUrl = String(value ?? "").trim();
  if (!imageUrl || imageUrl.length > 2000) return "";
  try {
    const parsed = new URL(imageUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

export function imageOverridesFromMenuDocs(docs) {
  const overrides = {};
  for (const doc of Array.isArray(docs) ? docs : []) {
    const id = String(doc?.id ?? "");
    const imageUrl = sanitizeMenuImageUrl(doc?.imageUrl);
    if (!ITEM_ID.test(id) || !imageUrl) continue;
    overrides[id] = imageUrl;
  }
  return overrides;
}

export function readMenuImageOverrides(path = MENU_IMAGE_OVERRIDES_PATH) {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return imageOverridesFromMenuDocs(Object.entries(parsed).map(([id, imageUrl]) => ({ id, imageUrl })));
  } catch (error) {
    if (error?.code === "ENOENT") return {};
    throw error;
  }
}

export function writeMenuImageOverrides(overrides, path = MENU_IMAGE_OVERRIDES_PATH) {
  const clean = imageOverridesFromMenuDocs(Object.entries(overrides ?? {}).map(([id, imageUrl]) => ({ id, imageUrl })));
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(clean, null, 2)}\n`, "utf8");
  renameSync(temporary, path);
  return clean;
}

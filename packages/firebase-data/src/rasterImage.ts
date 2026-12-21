// Inline pilot uploads are deliberately small enough for Firestore and the
// guest menu response. SVG and arbitrary data URLs are never accepted.
export const MAX_INLINE_IMAGE_CHARS = 40_000;
const INLINE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

export function isInlineRasterImage(value: string): boolean {
  if (value.length > MAX_INLINE_IMAGE_CHARS) return false;
  const match = INLINE.exec(value);
  if (!match || match[2].length % 4 !== 0) return false;
  // Match file signatures using just the first few Base64 bytes.
  const payload = match[2];
  if (match[1] === "jpeg") return payload.startsWith("/9j/");
  if (match[1] === "png") return payload.startsWith("iVBORw0KGgo");
  try {
    const header = atob(payload.slice(0, 16));
    return header.slice(0, 4) === "RIFF" && header.slice(8, 12) === "WEBP";
  } catch { return false; }
}

export function normalizeRasterImageUrl(value: unknown): string {
  const url = String(value ?? "").trim();
  if (!url) return "";
  if (isInlineRasterImage(url)) return url;
  let parsed: URL;
  try { parsed = new URL(url); }
  catch { throw new Error("Image URL must be a valid http(s) link."); }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Image URL must use http or https, or a valid small JPEG/PNG/WebP upload.");
  }
  if (parsed.username || parsed.password || parsed.href.length > 2000) throw new Error("Invalid image URL.");
  return parsed.href;
}

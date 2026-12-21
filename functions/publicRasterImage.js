const MAX_INLINE_IMAGE_CHARS = 40_000;
const INLINE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

/** Public image display only. Never accepts an SVG, HTML, script or oversized data URL. */
export function publicRasterImage(value) {
  const url = typeof value === "string" ? value.trim() : "";
  if (url.length <= 2000 && /^https:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" && !parsed.username && !parsed.password ? url : "";
    } catch { return ""; }
  }
  if (url.length > MAX_INLINE_IMAGE_CHARS) return "";
  const match = INLINE.exec(url);
  if (!match || match[2].length % 4 !== 0) return "";
  const bytes = Buffer.from(match[2].slice(0, 16), "base64");
  const valid = match[1] === "jpeg"
    ? bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    : match[1] === "png"
      ? bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      : bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP";
  return valid ? url : "";
}

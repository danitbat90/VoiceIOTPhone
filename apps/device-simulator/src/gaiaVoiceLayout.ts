/** Shortest signed turn, in degrees, from `current` toward `target`. */
export function shortestAngleDelta(current: number, target: number): number {
  return ((target - current + 180) % 360 + 360) % 360 - 180;
}

/** Wrap a caption onto concentric arcs the same way the GAIA prototype does. */
export function wrapCaptionLines(
  text: string,
  measureWidth: (line: string) => number,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    if (!word) continue;
    const candidate = line ? `${line} ${word}` : word;
    if (measureWidth(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) {
      lines.push(line);
      line = "";
    }
    for (const char of Array.from(word)) {
      if (line && measureWidth(line + char) > maxWidth) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Karaoke paging for live speech captions: wrap into lines, then keep only the
 * latest page. When the text outgrows the band, older lines drop and writing
 * continues on a clean page (no overflow toward the disc edge).
 */
export function karaokeCaptionLines(
  text: string,
  measureWidth: (line: string) => number,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const limit = Math.max(1, maxLines);
  const wrapped = wrapCaptionLines(text, measureWidth, maxWidth);
  if (wrapped.length <= limit) return wrapped;
  return wrapped.slice(-limit);
}

export function voiceCaptionGeometry(lineCount: number): {
  centerY: number;
  lineSpacing: number;
  firstRadius: number;
  statusRadius: number;
} {
  const count = Math.max(1, lineCount);
  const centerY = 470;
  const lineSpacing = 44;
  const statusGap = 52;
  const captionHeight = 40;
  // Just under the halo / center ring — higher in the disc than the outer rim.
  const textBandCenter = 328;
  const firstRadius = textBandCenter - ((count - 1) * lineSpacing + statusGap - captionHeight) / 2;
  const statusRadius = firstRadius + (count - 1) * lineSpacing + statusGap;
  return { centerY, lineSpacing, firstRadius, statusRadius };
}

/** Lower circular arc, concentric with the center ring (same geometry for LTR and RTL). */
export function voiceArcPath(radius: number, centerY: number): string {
  const halfAngle = Math.PI / 2.55;
  const dx = radius * Math.sin(halfAngle);
  const y = centerY + radius * Math.cos(halfAngle);
  return `M ${500 - dx} ${y} A ${radius} ${radius} 0 0 0 ${500 + dx} ${y}`;
}

/** Pass-through for arc labels (Hebrew reads correctly without grapheme reversal). */
export function arcDisplayText(text: string, _rtl = false): string {
  return text;
}

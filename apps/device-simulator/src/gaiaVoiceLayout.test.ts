import { describe, expect, it } from "vitest";
import {
  arcDisplayText,
  karaokeCaptionLines,
  shortestAngleDelta,
  voiceArcPath,
  voiceCaptionGeometry,
  wrapCaptionLines,
} from "./gaiaVoiceLayout";

describe("GAIA live voice layout", () => {
  it("turns the interface toward the diner along the short arc", () => {
    expect(shortestAngleDelta(0, 90)).toBe(90);
    expect(shortestAngleDelta(10, 350)).toBe(-20);
    expect(shortestAngleDelta(20, 20)).toBe(0);
  });

  it("wraps captions to the arc width", () => {
    const lines = wrapCaptionLines("How may I help you?", (line) => line.length * 10, 100);
    expect(lines).toEqual(["How may I", "help you?"]);
  });

  it("pages karaoke captions onto a clean slate when the band is full", () => {
    const measure = (line: string) => line.length * 10;
    // Each word is ≤5 chars so it fits a 60-wide line alone; pages keep the latest 2 lines.
    const page = karaokeCaptionLines(
      "one two three four five six",
      measure,
      60,
      2,
    );
    expect(page).toEqual(["five", "six"]);
  });

  it("keeps caption arcs below the center ring and farther from the halo", () => {
    const geometry = voiceCaptionGeometry(2);
    expect(geometry.firstRadius).toBeLessThan(geometry.statusRadius);
    expect(geometry.firstRadius).toBeGreaterThan(280);
    expect(geometry.firstRadius).toBeLessThan(340);
    expect(geometry.centerY).toBeGreaterThan(400);
    expect(voiceArcPath(geometry.firstRadius, geometry.centerY)).toContain("A ");
  });

  it("keeps Hebrew and English arc labels in natural order", () => {
    expect(arcDisplayText("How may I help?", false)).toBe("How may I help?");
    expect(arcDisplayText("איך אפשר לעזור?", true)).toBe("איך אפשר לעזור?");
  });

  it("places the caption band just under the center halo", () => {
    expect(voiceCaptionGeometry(1).firstRadius).toBeGreaterThan(300);
    expect(voiceCaptionGeometry(1).firstRadius).toBeLessThan(350);
  });
});

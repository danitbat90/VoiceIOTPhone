import { RESTAURANT_THEME_IDS, DEFAULT_RESTAURANT_THEME_ID } from "@voice-iot-waiter/firebase-data";
import { DEFAULT_PALETTE_ID, PALETTE_IDS, PALETTES, type PaletteTokens } from "@voice-iot-waiter/i18n";
import { describe, expect, it } from "vitest";

function channel(hex: string, index: number): number {
  const value = Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function contrast(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const [r, g, b] = [0, 1, 2].map((index) => channel(hex, index));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

function expectReadable(id: string, mode: string, tokens: PaletteTokens) {
  const pairs: Array<[string, string, string]> = [
    ["text", tokens.textPrimary, tokens.background],
    ["secondary text", tokens.textSecondary, tokens.background],
    ["muted text", tokens.textMuted, tokens.background],
    ["price", tokens.price, tokens.background],
    ["brand", tokens.brand, tokens.background],
    ["button", tokens.onPrimary, tokens.primary],
    ["button hover", tokens.onPrimary, tokens.primaryHover],
    ["button active", tokens.onPrimary, tokens.primaryActive],
    ["accent", tokens.onAccent, tokens.accent],
    ["success", tokens.success, tokens.background],
    ["warning", tokens.warning, tokens.background],
    ["error", tokens.error, tokens.background],
    ["info", tokens.info, tokens.background],
  ];
  const failures = pairs
    .filter(([, foreground, background]) => contrast(foreground, background) < 4.5)
    .map(([label, foreground, background]) => `${id} ${mode} ${label} ${foreground} on ${background} = ${contrast(foreground, background).toFixed(2)}`);
  expect(failures).toEqual([]);
}

describe("premium restaurant themes", () => {
  it("registers the same themes in the palette system and the restaurant contract", () => {
    expect([...PALETTE_IDS]).toEqual([...RESTAURANT_THEME_IDS]);
    expect(DEFAULT_PALETTE_ID).toBe("gaia-bronze");
    expect(DEFAULT_RESTAURANT_THEME_ID).toBe("gaia-bronze");
    for (const id of PALETTE_IDS) {
      expect(PALETTES[id].swatches).toHaveLength(4);
      expect(PALETTES[id].light.background).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(PALETTES[id].dark.background).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });

  it("keeps text and controls readable on every premium theme", () => {
    for (const id of PALETTE_IDS) {
      if (id === "gaia-bronze") continue;
      expectReadable(id, "light", PALETTES[id].light);
      expectReadable(id, "dark", PALETTES[id].dark);
    }
  });

  it("shows the specified colors on each added theme strip", () => {
    expect(PALETTES["petrol-copper"].swatches).toEqual(["#153E43", "#286267", "#B87552", "#F4EBDD"]);
    expect(PALETTES["midnight-pearl"].swatches).toEqual(["#1C2B46", "#405675", "#C4CDD6", "#F5F3ED"]);
    expect(PALETTES["olive-limestone"].swatches).toEqual(["#454C35", "#727B57", "#CFC5AD", "#F3EFE5"]);
    expect(PALETTES["aubergine-rose"].swatches).toEqual(["#42283F", "#76536C", "#D2B1B2", "#F5EDE7"]);
    expect(PALETTES["cobalt-porcelain"].swatches).toEqual(["#203B70", "#526D9B", "#D9E1EB", "#F7F5F0"]);
    expect(PALETTES["noir-bronze"].swatches).toEqual(["#252524", "#51443A", "#A77A50", "#EFE5D7"]);
    expect(PALETTES["blue-mist"].swatches).toEqual(["#405763", "#81939A", "#C7C6BE", "#F2F0E9"]);
    expect(PALETTES["champagne-blush"].swatches).toEqual(["#92715E", "#C3A58F", "#E6D4C8", "#FAF4EC"]);
    for (const id of ["petrol-copper", "midnight-pearl", "olive-limestone", "aubergine-rose", "cobalt-porcelain", "noir-bronze", "blue-mist", "champagne-blush"] as const) {
      expect(PALETTES[id].light.primary).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(PALETTES[id].light.secondary).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(PALETTES[id].light.accent).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(PALETTES[id].light.background).toBe(PALETTES[id].swatches[3]);
      expect(PALETTES[id].dark.primary).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });

  it("keeps the original theme strips unchanged", () => {
    expect(PALETTES["gaia-bronze"].swatches).toEqual(["#594633", "#ad8955", "#d7c49e", "#fcf9f2"]);
    expect(PALETTES["navy-champagne"].swatches).toEqual(["#14283F", "#E9DCC5", "#F7F3EA", "#B69A70"]);
    expect(PALETTES["mocha-luxury"].swatches).toEqual(["#49352C", "#795B49", "#B9A18A", "#F3EADF"]);
    expect(PALETTES["forest-gold"].swatches).toEqual(["#183B32", "#315747", "#EDE8D9", "#B39A62"]);
    expect(PALETTES["burgundy-elegance"].swatches).toEqual(["#542735", "#813F50", "#E8D5D1", "#F6EFE7"]);
    expect(PALETTES["black-silver"].swatches).toEqual(["#202326", "#41464A", "#B9BFC2", "#F4F3EF"]);
    expect(PALETTES["sage-sand"].swatches).toEqual(["#657568", "#A5AD9B", "#D8CBB7", "#F5F0E7"]);
    expect(PALETTES["midnight-plum"].swatches).toEqual(["#302238", "#62465F", "#C8B5C8", "#F1E9DF"]);
    expect(PALETTES["terracotta-caramel"].swatches).toEqual(["#A75E43", "#C18A61", "#D9B99A", "#F6EDE1"]);
  });

  it("preserves readable bronze text while keeping the original button colors", () => {
    expect(contrast(PALETTES["gaia-bronze"].light.textPrimary, PALETTES["gaia-bronze"].light.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(PALETTES["gaia-bronze"].dark.textPrimary, PALETTES["gaia-bronze"].dark.background)).toBeGreaterThanOrEqual(4.5);
    expect(PALETTES["gaia-bronze"].light.primary).toBe("#ad8955");
    expect(PALETTES["gaia-bronze"].light.background).toBe("#fcf9f2");
    expect(PALETTES["gaia-bronze"].dark.background).toBe("#17120e");
  });
});

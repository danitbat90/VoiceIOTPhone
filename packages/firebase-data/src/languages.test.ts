import { describe, expect, test } from "vitest";
import {
  menuDisplayName,
  normalizeGuestLanguageCode,
  normalizeSupportedLanguageCodes,
} from "./languages";

describe("normalizeGuestLanguageCode", () => {
  test("keeps ISO codes", () => {
    expect(normalizeGuestLanguageCode("fr")).toBe("fr");
    expect(normalizeGuestLanguageCode("FR-fr")).toBe("fr");
    expect(normalizeGuestLanguageCode("he")).toBe("he");
  });

  test("maps common labels including French", () => {
    expect(normalizeGuestLanguageCode("French")).toBe("fr");
    expect(normalizeGuestLanguageCode("français")).toBe("fr");
    expect(normalizeGuestLanguageCode("צרפתית")).toBe("fr");
  });

  test("falls back for empty or unknown labels", () => {
    expect(normalizeGuestLanguageCode("", "he")).toBe("he");
    expect(normalizeGuestLanguageCode("????", "en")).toBe("en");
  });
});

describe("menuDisplayName", () => {
  test("uses the stored guest-language name and keeps Hebrew as the fallback", () => {
    const names = { en: "Margherita", ru: "Маргарита", fr: "Margherita", he: "לא זה", "": "x" };
    expect(menuDisplayName("מרגריטה", names, "en")).toBe("Margherita");
    expect(menuDisplayName("מרגריטה", names, "en-US")).toBe("Margherita");
    expect(menuDisplayName("מרגריטה", names, "ru")).toBe("Маргарита");
    expect(menuDisplayName("מרגריטה", names, "he")).toBe("מרגריטה");
    expect(menuDisplayName("מרגריטה", names, "ar")).toBe("מרגריטה");
    expect(menuDisplayName("מרגריטה", { en: "  " }, "en")).toBe("מרגריטה");
  });
});

describe("normalizeSupportedLanguageCodes", () => {
  test("normalizes and dedupes labels", () => {
    expect(normalizeSupportedLanguageCodes(["he", "French", "fr", "english"])).toEqual([
      "he",
      "fr",
      "en",
    ]);
  });
});

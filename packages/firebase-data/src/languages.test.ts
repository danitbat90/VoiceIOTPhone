import { describe, expect, test } from "vitest";
import {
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

describe("normalizeSupportedLanguageCodes", () => {
  test("normalizes and dedupes labels", () => {
    expect(normalizeSupportedLanguageCodes(["he", "French", "fr", "english"])).toEqual([
      "he",
      "fr",
      "en",
    ]);
  });
});

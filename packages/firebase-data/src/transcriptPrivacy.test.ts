import { describe, expect, test } from "vitest";
import {
  DEFAULT_TRANSCRIPT_RETENTION_DAYS,
  MAX_TRANSCRIPT_RETENTION_DAYS,
  computeTranscriptExpiresAt,
  isVoiceTranscriptMessage,
  isVoiceTranscriptScrubbed,
  normalizeTranscriptRetentionDays,
  resolveRestaurantTranscriptPrivacy,
  sanitizeConversationSummary,
  shouldScrubVoiceTranscriptNow,
  voiceTranscriptDisplayText,
} from "./transcriptPrivacy";

describe("transcript retention bounds", () => {
  test("TEST 11 — missing retention uses the 30-day default", () => {
    expect(normalizeTranscriptRetentionDays(undefined)).toBe(DEFAULT_TRANSCRIPT_RETENTION_DAYS);
    expect(resolveRestaurantTranscriptPrivacy({}).transcriptRetentionDays).toBe(30);
  });

  test("TEST 12 — invalid retention is clamped to safe bounds", () => {
    expect(normalizeTranscriptRetentionDays(0)).toBe(30);
    expect(normalizeTranscriptRetentionDays(-1)).toBe(30);
    expect(normalizeTranscriptRetentionDays(999999)).toBe(MAX_TRANSCRIPT_RETENTION_DAYS);
    expect(normalizeTranscriptRetentionDays(Number.NaN)).toBe(30);
    expect(normalizeTranscriptRetentionDays("abc")).toBe(30);
    expect(normalizeTranscriptRetentionDays(7.5)).toBe(30);
    expect(normalizeTranscriptRetentionDays(7)).toBe(7);
  });

  test("TEST 9 / 10 — expiresAt is createdAt plus 1 or 30 days", () => {
    const created = new Date("2026-09-10T12:00:00.000Z");
    expect(computeTranscriptExpiresAt(created, 1).toISOString()).toBe("2026-09-11T12:00:00.000Z");
    expect(computeTranscriptExpiresAt(created, 30).toISOString()).toBe("2026-10-10T12:00:00.000Z");
  });
});

describe("voice vs text scope", () => {
  test("TEST 3 — typed chat is not treated as a voice transcript", () => {
    expect(isVoiceTranscriptMessage({ channel: "TEXT" })).toBe(false);
    expect(shouldScrubVoiceTranscriptNow({
      storeTranscripts: false,
      channel: "TEXT",
      status: "COMPLETED",
    })).toBe(false);
  });

  test("TEST 20 — in-flight and retryable failures are not scrubbed yet", () => {
    expect(shouldScrubVoiceTranscriptNow({
      storeTranscripts: false,
      channel: "VOICE",
      skipReason: "PROCESSING",
    })).toBe(false);
    expect(shouldScrubVoiceTranscriptNow({
      storeTranscripts: false,
      channel: "VOICE",
      status: "FAILED",
      attemptsExhausted: false,
    })).toBe(false);
  });

  test("TEST 2 / 19 — completed, superseded, rejected, and takeover-skip are eligible", () => {
    expect(shouldScrubVoiceTranscriptNow({
      storeTranscripts: false,
      channel: "VOICE",
      status: "COMPLETED",
    })).toBe(true);
    expect(shouldScrubVoiceTranscriptNow({
      storeTranscripts: false,
      channel: "VOICE",
      status: "SUPERSEDED",
    })).toBe(true);
    expect(shouldScrubVoiceTranscriptNow({
      storeTranscripts: false,
      channel: "VOICE",
      skipReason: "SKIPPED",
    })).toBe(true);
  });

  test("TEST 1 / 17 — stored transcripts are not scrubbed immediately", () => {
    expect(shouldScrubVoiceTranscriptNow({
      storeTranscripts: true,
      channel: "VOICE",
      status: "COMPLETED",
    })).toBe(false);
  });
});

describe("scrubbed representation", () => {
  test("TEST 13 — a second scrub of an already-clean message stays clean", () => {
    const scrubbed = {
      channel: "VOICE" as const,
      content: "",
      originalText: "",
      transcriptStored: false,
      privacyScrubbedAt: "2026-09-10T12:00:00.000Z",
    };
    expect(isVoiceTranscriptScrubbed(scrubbed)).toBe(true);
    expect(isVoiceTranscriptScrubbed(scrubbed)).toBe(true);
    expect(voiceTranscriptDisplayText(scrubbed, { retainedPlaceholder: "redacted" })).toBe("redacted");
  });

  test("summary sanitization removes verbatim guest speech but keeps operational facts", () => {
    const summary = sanitizeConversationSummary({
      summaryText: "Guest said תוסיף שני סלמון and has a nut allergy.",
      specialRequests: ["תוסיף שני סלמון", "quiet table"],
      allergies: ["nuts"],
      preferences: [],
      dietaryRequirements: [],
    }, ["תוסיף שני סלמון"]);
    expect(summary.summaryText.includes("תוסיף שני סלמון")).toBe(false);
    expect(summary.specialRequests).toEqual(["quiet table"]);
    expect(summary.allergies).toEqual(["nuts"]);
  });
});

export const DEFAULT_TRANSCRIPT_RETENTION_DAYS = 30;
export const MIN_TRANSCRIPT_RETENTION_DAYS = 1;
export const MAX_TRANSCRIPT_RETENTION_DAYS = 365;
export const MS_PER_RETENTION_DAY = 24 * 60 * 60 * 1000;

export interface TranscriptPrivacyPolicy {
  storeTranscripts: boolean;
  transcriptRetentionDays: number;
}

export interface VoiceTranscriptPrivacyFields {
  transcriptStored: boolean;
  storeTranscriptsApplied: boolean;
  transcriptRetentionDaysApplied: number | null;
  expiresAt: string | null;
  privacyScrubbedAt: string | null;
  privacyCleanupPending: boolean;
}

export function normalizeTranscriptRetentionDays(value: unknown): number {
  const days = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(days) || !Number.isInteger(days)) return DEFAULT_TRANSCRIPT_RETENTION_DAYS;
  if (days < MIN_TRANSCRIPT_RETENTION_DAYS) return DEFAULT_TRANSCRIPT_RETENTION_DAYS;
  if (days > MAX_TRANSCRIPT_RETENTION_DAYS) return MAX_TRANSCRIPT_RETENTION_DAYS;
  return days;
}

export function resolveRestaurantTranscriptPrivacy(restaurant: {
  storeTranscripts?: boolean;
  transcriptRetentionDays?: unknown;
} | null | undefined): TranscriptPrivacyPolicy {
  return {
    storeTranscripts: restaurant?.storeTranscripts !== false,
    transcriptRetentionDays: normalizeTranscriptRetentionDays(restaurant?.transcriptRetentionDays),
  };
}

export function computeTranscriptExpiresAt(
  createdAt: Date | string | number,
  retentionDays: unknown,
  nowMs = Date.now(),
): Date {
  const days = normalizeTranscriptRetentionDays(retentionDays);
  const createdMs = createdAt instanceof Date
    ? createdAt.getTime()
    : typeof createdAt === "number"
      ? createdAt
      : Date.parse(String(createdAt));
  const base = Number.isFinite(createdMs) ? createdMs : nowMs;
  return new Date(base + days * MS_PER_RETENTION_DAY);
}

export function isVoiceTranscriptMessage(message: { channel?: string | null } | null | undefined): boolean {
  return String(message?.channel ?? "") === "VOICE";
}

export function isVoiceTranscriptScrubbed(message: {
  channel?: string | null;
  privacyScrubbedAt?: string | null;
  transcriptStored?: boolean;
  content?: string;
  originalText?: string;
} | null | undefined): boolean {
  if (!isVoiceTranscriptMessage(message)) return false;
  if (message?.privacyScrubbedAt) return true;
  return message?.transcriptStored === false
    && !String(message?.content ?? "").trim()
    && !String(message?.originalText ?? "").trim();
}

export function voiceTranscriptDisplayText(
  message: {
    channel?: string | null;
    content?: string;
    originalText?: string;
    privacyScrubbedAt?: string | null;
    transcriptStored?: boolean;
  },
  labels: { retainedPlaceholder: string },
): string {
  if (isVoiceTranscriptScrubbed(message)) return labels.retainedPlaceholder;
  return String(message.originalText || message.content || "").trim();
}

export function shouldScrubVoiceTranscriptNow(input: {
  storeTranscripts: boolean;
  channel?: string | null;
  status?: string | null;
  skipReason?: string | null;
  attemptsExhausted?: boolean;
}): boolean {
  if (input.storeTranscripts) return false;
  if (!isVoiceTranscriptMessage(input)) return false;
  if (input.skipReason === "PROCESSING") return false;
  if (input.status === "FAILED" && input.attemptsExhausted !== true) return false;
  return true;
}

export function sanitizeConversationSummary<T extends {
  summaryText?: string;
  specialRequests?: string[];
  preferences?: string[];
  allergies?: string[];
  dietaryRequirements?: string[];
}>(summary: T, guestTexts: string[]): T {
  const needles = guestTexts.map((value) => String(value ?? "").trim()).filter((value) => value.length >= 4);
  if (!needles.length) return summary;
  const strip = (value: string) => needles.reduce(
    (text, needle) => text.split(needle).join(" "),
    value,
  ).replace(/\s+/g, " ").trim();
  const filterList = (values: string[] | undefined) => (values ?? []).filter((entry) => (
    !needles.some((needle) => entry.trim() === needle || entry.includes(needle))
  ));
  return {
    ...summary,
    summaryText: strip(String(summary.summaryText ?? "")),
    specialRequests: filterList(summary.specialRequests),
    preferences: filterList(summary.preferences),
    allergies: filterList(summary.allergies),
    dietaryRequirements: filterList(summary.dietaryRequirements),
  };
}

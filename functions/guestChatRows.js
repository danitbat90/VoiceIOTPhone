const MS_PER_RETENTION_DAY = 24 * 60 * 60 * 1000;

export function selectRetainedGuestChatRows(snap, policy, nowMs) {
  if (!policy.storeTranscripts) return [];
  const rows = snap.exists && Array.isArray(snap.data()?.messages) ? snap.data().messages : [];
  const cutoff = nowMs - policy.transcriptRetentionDays * MS_PER_RETENTION_DAY;
  const legacyTime = snap.data()?.updatedAt?.toMillis?.() ?? snap.updateTime?.toMillis?.() ?? 0;
  return rows.filter((row) => row && ["GUEST", "ASSISTANT"].includes(row.role) && typeof row.text === "string"
    && Number.isFinite(row.createdAtMs ?? legacyTime) && (row.createdAtMs ?? legacyTime) > cutoff).slice(-20)
    .map((row) => ({
      ...(Array.isArray(row.quickReplies) ? { quickReplies: row.quickReplies.filter(value => typeof value === "string") } : {}),
      ...(row.addConfirmation === true ? { addConfirmation: true } : {}),
      role: row.role, text: row.text, createdAtMs: row.createdAtMs ?? legacyTime,
      ...(typeof row.eventId === "string" ? { eventId: row.eventId } : {}),
      ...Object.fromEntries(["menuInformationUnavailable", "orderingUnavailable", "assistantUnavailable"]
        .filter((key) => typeof row[key] === "boolean").map((key) => [key, row[key]])),
    }));
}


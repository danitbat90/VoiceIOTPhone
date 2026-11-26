const LATENCY_STAGE_NAMES = Object.freeze([
  "localizationMs",
  "claimMs",
  "contextLoadMs",
  "prefetchMs",
  "providerMs",
  "applyMs",
]);

/** Prefetch is nested inside the provider stage and must not be double-counted in otherMs. */
const LATENCY_PRIMARY_STAGE_NAMES = Object.freeze([
  "localizationMs",
  "claimMs",
  "contextLoadMs",
  "providerMs",
  "applyMs",
]);

function safeElapsed(startedAt, endedAt) {
  const elapsed = Number(endedAt) - Number(startedAt);
  return Number.isFinite(elapsed) ? Math.max(0, Math.round(elapsed)) : 0;
}

/**
 * Lightweight per-turn latency tracker.
 *
 * It deliberately has no Firebase dependency so the orchestration can be unit tested.
 * `measure` records elapsed time even when the measured operation throws.
 */
export function createTurnLatencyTracker(now = () => Date.now()) {
  const startedAt = Number(now());
  const stages = Object.create(null);

  return {
    async measure(stageName, operation) {
      const stageStartedAt = Number(now());
      try {
        return await operation();
      } finally {
        stages[stageName] = Math.max(0, Number(stages[stageName] ?? 0)) + safeElapsed(stageStartedAt, Number(now()));
      }
    },

    snapshot() {
      const totalTurnMs = safeElapsed(startedAt, Number(now()));
      const normalizedStages = Object.fromEntries(
        LATENCY_STAGE_NAMES.map((name) => [name, Math.max(0, Number(stages[name] ?? 0))]),
      );
      const measuredMs = LATENCY_PRIMARY_STAGE_NAMES.reduce(
        (sum, name) => sum + Math.max(0, Number(normalizedStages[name] ?? 0)),
        0,
      );
      return {
        ...normalizedStages,
        totalTurnMs,
        otherMs: Math.max(0, totalTurnMs - measuredMs),
      };
    },
  };
}

export { LATENCY_STAGE_NAMES, LATENCY_PRIMARY_STAGE_NAMES };

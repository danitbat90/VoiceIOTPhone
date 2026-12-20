import type { GuestDrinkTiming } from "./entryFlow";

function normalized(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Only a unique exact name and available label form a typed per-line choice. */
export function matchNamedDrinkTiming(
  text: string,
  drinks: Array<{ lineId: string; names: string[] }>,
  choices: ReadonlyArray<readonly [GuestDrinkTiming, string]>,
): { lineId: string; timing: GuestDrinkTiming } | undefined {
  if (/[?؟]/u.test(text)) return undefined;
  const input = normalized(text);
  const matches = drinks.flatMap(({ lineId, names }) => choices
    .filter(([, label]) => names.some((name) => {
      const item = normalized(name);
      const timing = normalized(label);
      return Boolean(item && timing) && (input === item + " " + timing || input === timing + " " + item);
    }))
    .map(([timing]) => ({ lineId, timing })));
  return matches.length === 1 ? matches[0] : undefined;
}

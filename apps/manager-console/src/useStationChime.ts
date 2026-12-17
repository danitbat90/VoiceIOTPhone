import { useEffect, useRef } from "react";

export function useStationChime(keys: readonly string[], onChime?: () => void) {
  const previous = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!onChime) return;
    if (keys.some((key) => previous.current && !previous.current.has(key))) onChime();
    previous.current = new Set(keys);
  }, [keys, onChime]);
}

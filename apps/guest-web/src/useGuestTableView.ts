import { useEffect, useState } from "react";
import type { GuestServices, GuestTableView } from "./entryFlow";

export function useGuestTableView(sessionId: string | null, services: GuestServices, reloadKey = 0) {
  const [view, setView] = useState<GuestTableView | null>(null);
  const [loading, setLoading] = useState(Boolean(sessionId && services.loadTableView));
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!sessionId || !services.loadTableView) {
      setView(null);
      setLoading(false);
      setError(false);
      return undefined;
    }
    let cancelled = false;
    let seenLive = false;
    setView(null);
    setLoading(true);
    setError(false);
    const unsubscribe = services.subscribeTableView?.(sessionId, (next) => {
      if (cancelled || next.sessionId !== sessionId) return;
      seenLive = true;
      setView(next);
      setLoading(false);
      setError(false);
    });
    services.loadTableView(sessionId).then((next) => {
      if (cancelled || seenLive) return;
      setView(next);
      setLoading(false);
    }).catch(() => {
      if (cancelled || seenLive) return;
      setError(true);
      setLoading(false);
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [sessionId, services, reloadKey]);

  return { view, loading, error };
}

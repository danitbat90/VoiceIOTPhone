import { useEffect, useRef, useState } from "react";
import type { GuestServices, GuestTableView } from "./entryFlow";

export function useGuestTableView(sessionId: string | null, services: GuestServices, reloadKey = 0) {
  const [view, setView] = useState<GuestTableView | null>(null);
  const [loading, setLoading] = useState(Boolean(sessionId && services.loadTableView));
  const [error, setError] = useState(false);
  const loadedSession = useRef<string | null>(null);

  useEffect(() => {
    if (!sessionId || !services.loadTableView) {
      loadedSession.current = null;
      setView(null);
      setLoading(false);
      setError(false);
      return undefined;
    }
    let cancelled = false;
    const sameSession = loadedSession.current === sessionId;
    if (!sameSession) setView(null);
    loadedSession.current = sessionId;
    let generation = 0;
    let unsubscribe: (() => void) | undefined;
    const stop = () => {
      generation++;
      unsubscribe?.();
      unsubscribe = undefined;
    };
    const offline = () => {
      stop();
      setError(true);
      setLoading(false);
    };
    const connect = () => {
      if (!navigator.onLine) return offline();
      stop();
      const current = generation;
      let seenLive = false;
      setLoading(true);
      setError(false);
      const accept = (next: GuestTableView) => {
        if (cancelled || current !== generation || next.sessionId !== sessionId) return;
        setView(next);
        setLoading(false);
        setError(false);
      };
      const fail = () => {
        if (cancelled || current !== generation) return;
        setError(true);
        setLoading(false);
      };
      unsubscribe = services.subscribeTableView?.(sessionId, (next) => {
        if (next.sessionId !== sessionId) return;
        seenLive = true;
        accept(next);
      }, () => {
        seenLive = true;
        fail();
      });
      services.loadTableView!(sessionId).then((next) => {
        if (seenLive) return;
        if (next.sessionId !== sessionId) return fail();
        accept(next);
      }).catch(() => { if (!seenLive) fail(); });
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", connect);
    connect();
    return () => {
      cancelled = true;
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", connect);
      stop();
    };
  }, [sessionId, services, reloadKey]);

  return { view: view?.sessionId === sessionId ? view : null, loading, error };
}

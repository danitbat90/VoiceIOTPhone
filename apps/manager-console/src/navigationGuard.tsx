import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

export interface NavigationGuardCopy {
  title: string;
  message: string;
  stay: string;
  discard: string;
  dir: "ltr" | "rtl";
}

interface NavigationBlocker {
  active: () => boolean;
  discard: () => void;
  labels: () => NavigationGuardCopy;
}

interface NavigationGuardContextValue {
  register: (blocker: NavigationBlocker) => () => void;
  requestNavigation: (proceed: () => void) => void;
}

const NavigationGuardContext = createContext<NavigationGuardContextValue | null>(null);

function proceedImmediately(proceed: () => void) {
  proceed();
}

export function NavigationGuardProvider({ children }: { children: ReactNode }) {
  const blockerRef = useRef<NavigationBlocker | null>(null);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const api = useRef<NavigationGuardContextValue>({
    register(blocker) {
      blockerRef.current = blocker;
      return () => {
        if (blockerRef.current === blocker) blockerRef.current = null;
      };
    },
    requestNavigation(proceed) {
      const blocker = blockerRef.current;
      if (!blocker?.active()) {
        proceed();
        return;
      }
      setPending(() => proceed);
    },
  }).current;

  useEffect(() => {
    if (!pending) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPending(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending]);

  function stay() {
    setPending(null);
  }

  function discardAndContinue() {
    const proceed = pending;
    blockerRef.current?.discard();
    setPending(null);
    proceed?.();
  }

  const copy = pending ? blockerRef.current?.labels() : null;

  return (
    <NavigationGuardContext.Provider value={api}>
      {children}
      {pending && copy ? (
        <div className="modal-backdrop navigation-guard" role="presentation" onMouseDown={stay}>
          <article
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="navigation-guard-title"
            dir={copy.dir}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 id="navigation-guard-title">{copy.title}</h2>
            <p>{copy.message}</p>
            <div className="form-actions">
              <button type="button" className="navigation-guard-stay" onClick={stay}>{copy.stay}</button>
              <button type="button" className="primary-action navigation-guard-discard" onClick={discardAndContinue}>{copy.discard}</button>
            </div>
          </article>
        </div>
      ) : null}
    </NavigationGuardContext.Provider>
  );
}

export function useRequestNavigation() {
  return useContext(NavigationGuardContext)?.requestNavigation ?? proceedImmediately;
}

export function useUnsavedNavigationGuard(guard: {
  when: boolean;
  dir: "ltr" | "rtl";
  title: string;
  message: string;
  stay: string;
  discard: string;
  onDiscard: () => void;
}) {
  const context = useContext(NavigationGuardContext);
  const guardRef = useRef(guard);
  guardRef.current = guard;
  useEffect(() => {
    if (!context) return undefined;
    return context.register({
      active: () => guardRef.current.when,
      discard: () => guardRef.current.onDiscard(),
      labels: () => ({
        title: guardRef.current.title,
        message: guardRef.current.message,
        stay: guardRef.current.stay,
        discard: guardRef.current.discard,
        dir: guardRef.current.dir,
      }),
    });
  }, [context]);
}

/** Keeps a controlled select on its current value until navigation is allowed. */
export function retainControlledValue(
  element: HTMLSelectElement,
  current: string,
  requestNavigation: (proceed: () => void) => void,
  apply: (value: string) => void,
) {
  const next = element.value;
  if (next === current) return;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(element, current);
  requestNavigation(() => apply(next));
}

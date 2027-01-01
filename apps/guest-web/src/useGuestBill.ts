import { useCallback, useEffect, useRef, useState } from "react";
import type { GuestServices, GuestTableBill, PaySelection } from "./entryFlow";
import { allocationKey, billRows, hasHeld } from "./guestBillSummary";

export type PaymentTarget = { amountMinor: number; selections?: PaySelection[]; accountId?: string; remainderKey?: string };

export function remainderKey(bill: GuestTableBill) {
  return JSON.stringify(billRows(bill).filter(row => row.available)
    .map(row => [row.key, row.available, row.unitMinor]).sort());
}

/** Validate the exact reviewed allocation again whenever the server publishes a new bill. */
export function currentTarget(bill: GuestTableBill, target: PaymentTarget) {
  if (!Number.isSafeInteger(target.amountMinor) || target.amountMinor <= 0) return false;
  if (target.accountId) {
    return !hasHeld(bill) && bill.accounts?.some((a) => a.accountId === target.accountId && a.status === "RESERVED"
      && a.billAmountMinor === target.amountMinor)
      && !bill.cashRequests?.some((r) => r.accountId === target.accountId);
  }
  const payable = bill.sharedPayableMinor ?? bill.outstandingMinor;
  if (!target.selections?.length) return target.amountMinor === payable && !hasHeld(bill)
    && (!target.remainderKey || target.remainderKey === remainderKey(bill));
  const rows = new Map(billRows(bill).map(row => [row.key, row]));
  let total = 0;
  for (const selection of target.selections) {
    const key = allocationKey(selection);
    const row = rows.get(key);
    if (!row || !Number.isInteger(selection.quantity) || selection.quantity < 1 || row.available < selection.quantity) return false;
    rows.delete(key);
    total += row.unitMinor * selection.quantity;
  }
  return total === target.amountMinor && total <= payable;
}

export function useGuestBill(services: GuestServices, sessionId: string, polling: boolean) {
  const [snapshot, setSnapshot] = useState<{ sessionId: string; bill: GuestTableBill | null; unavailable: boolean } | null>(null);
  const scope = snapshot?.sessionId === sessionId ? snapshot : null;
  const version = useRef(0);
  const pending = useRef(false);
  const connected = useRef(!services.subscribeGuestUpdates);
  const [menuRevision, setMenuRevision] = useState(0);
  const [disconnected, setDisconnected] = useState(false);
  const refreshBill = useCallback(async () => {
    if (!services.loadBill || !navigator.onLine || !connected.current) return null;
    const sequence = ++version.current;
    pending.current = true;
    try {
      const next = await services.loadBill(sessionId);
      if (sequence !== version.current) return null;
      setSnapshot({ sessionId, bill: next, unavailable: false });
      return next;
    } catch {
      if (sequence === version.current) setSnapshot((previous) => ({
        sessionId, bill: previous?.sessionId === sessionId ? previous.bill : null, unavailable: true,
      }));
      return null;
    } finally {
      if (sequence === version.current) pending.current = false;
    }
  }, [services, sessionId]);

  useEffect(() => {
    const generation = version;
    if (!services.loadBill && !services.subscribeGuestUpdates) return;
    let unsubscribe: (() => void) | undefined;
    let active = true;
    const offline = () => {
      connected.current = false;
      setDisconnected(true);
      generation.current++;
      pending.current = false;
      setSnapshot(previous => ({
        sessionId, bill: previous?.sessionId === sessionId ? previous.bill : null, unavailable: true,
      }));
    };
    const reconnect = () => {
      unsubscribe?.();
      if (!navigator.onLine) return offline();
      if (services.subscribeGuestUpdates) offline();
      if (!services.subscribeGuestUpdates) {
        connected.current = true;
        setDisconnected(false);
        void refreshBill();
        return;
      }
      unsubscribe = services.subscribeGuestUpdates(sessionId, change => {
        if (!active || !navigator.onLine) return;
        if (change === "offline") return offline();
        if (change === "sync") {
          connected.current = true;
          setDisconnected(false);
        }
        if (!connected.current) return;
        if (change !== "bill") setMenuRevision(value => value + 1);
        if (change !== "menu") void refreshBill();
      });
    };
    const disconnect = () => {
      unsubscribe?.();
      unsubscribe = undefined;
      offline();
    };
    window.addEventListener("offline", disconnect);
    window.addEventListener("online", reconnect);
    reconnect();
    return () => {
      active = false;
      unsubscribe?.();
      generation.current++;
      pending.current = false;
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("online", reconnect);
    };
  }, [refreshBill, services.loadBill, services.subscribeGuestUpdates, sessionId]);

  useEffect(() => {
    if (!services.loadBill || !polling || services.subscribeGuestUpdates) return;
    const refresh = () => {
      if (!pending.current && !document.hidden) void refreshBill();
    };
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [services, polling, refreshBill]);
  return { bill: scope?.bill ?? null, billUnavailable: scope?.unavailable ?? false, refreshBill, menuRevision, disconnected };
}

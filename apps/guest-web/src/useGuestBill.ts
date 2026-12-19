import { useCallback, useEffect, useRef, useState } from "react";
import type { GuestServices, GuestTableBill } from "./entryFlow";

export type PaySelection = { orderId: string; lineId: string; quantity: number };
export type PaymentTarget = { amountMinor: number; selections?: PaySelection[]; accountId?: string };

/** Validate the exact reviewed allocation again whenever the server publishes a new bill. */
export function currentTarget(bill: GuestTableBill, target: PaymentTarget) {
  if (target.amountMinor <= 0) return false;
  if (target.accountId) {
    return bill.accounts?.some((a) => a.accountId === target.accountId && a.status === "RESERVED"
      && a.billAmountMinor === target.amountMinor)
      && !bill.cashRequests?.some((r) => r.accountId === target.accountId);
  }
  const payable = bill.sharedPayableMinor ?? bill.outstandingMinor;
  if (!target.selections?.length) return target.amountMinor === payable && !bill.hasHeldItems;
  let total = 0;
  for (const selection of target.selections) {
    const line = bill.orders.find((ticket) => ticket.orderId === selection.orderId)?.lines
      .find((row) => row.lineId === selection.lineId);
    if (!line || (line.lock && line.lock !== "open") || (line.availableQuantity ?? line.quantity) < selection.quantity) return false;
    total += line.shares?.length
      ? line.shares.reduce((sum, share) => sum + (share.status === "OPEN" ? share.amountMinor : 0), 0)
      : ((line.unitPriceMinor ?? 0) + (line.extrasMinor ?? 0)) * selection.quantity;
  }
  return total === target.amountMinor && total <= payable;
}

export function useGuestBill(services: GuestServices, sessionId: string, polling: boolean) {
  const [bill, setBill] = useState<GuestTableBill | null>(null);
  const [billUnavailable, setBillUnavailable] = useState(false);
  const version = useRef(0);
  const pending = useRef(false);
  const refreshBill = useCallback(async () => {
    if (!services.loadBill) return null;
    const sequence = ++version.current;
    pending.current = true;
    try {
      const next = await services.loadBill(sessionId);
      if (sequence !== version.current) return null;
      setBill(next);
      setBillUnavailable(false);
      return next;
    } catch {
      if (sequence === version.current) setBillUnavailable(true);
      return null;
    } finally {
      if (sequence === version.current) pending.current = false;
    }
  }, [services, sessionId]);

  useEffect(() => {
    const generation = version;
    void refreshBill();
    return () => { generation.current++; pending.current = false; };
  }, [refreshBill]);

  useEffect(() => {
    if (!services.loadBill || !polling) return;
    const refresh = () => {
      if (!pending.current && !document.hidden) void refreshBill();
    };
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [services, polling, refreshBill]);
  return { bill, billUnavailable, refreshBill };
}

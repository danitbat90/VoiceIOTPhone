import {
  addWaitlistEntry,
  clearTable,
  getSeatingBoard,
  guestLimitChangeAllowed,
  mayManageTableEntry,
  maySeatParty,
  openTableSession,
  removeWaitlistEntry,
  seatWaitlistParty,
  updateTableGuestLimit,
  type SeatingBoardSnapshot,
  type SeatingTableView,
  type SeatingVisualStatus,
  type TableProfile,
  type UserProfile,
  type WaitlistEntryView,
} from "@voice-iot-waiter/firebase-data";
import type { Locale } from "@voice-iot-waiter/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { TableEntryCard } from "./TableEntryCard";
import { getFirebaseFunctions } from "./firebase";
import type { PlatformLabels } from "./platformLabels";
import { areaUsesFloorMap, seatingLabels } from "./seatingLabels";

type AreaTab = "INSIDE" | "PATIO" | "UNASSIGNED";

export interface SeatingServices {
  load: (input: { restaurantId: string; branchId: string }) => Promise<SeatingBoardSnapshot>;
  openTable: (input: { tableId: string; guestLimit: number }) => Promise<{ sessionId: string; sessionCreated: boolean; guestLimit?: number | null }>;
  updateLimit: (input: { tableId: string; guestLimit: number }) => Promise<unknown>;
  closeSession: (input: { sessionId: string }) => Promise<unknown>;
  clearTable: (input: { tableId: string; acknowledgeUnpaid?: boolean }) => Promise<unknown>;
  addWaitlist: (input: { restaurantId: string; branchId: string; guestName: string; partySize: number; phone?: string; notes?: string }) => Promise<unknown>;
  removeWaitlist: (input: { entryId: string }) => Promise<unknown>;
  seatWaitlist: (input: { entryId: string; tableId: string }) => Promise<{
    sessionCreated?: boolean;
    entryRemoved?: boolean;
    entryRetained?: boolean;
    guestLimit?: number | null;
    outcome?: "SEATED" | "TABLE_ALREADY_OPEN";
  }>;
  confirm: (message: string) => boolean;
}

function defaultServices(): SeatingServices {
  const functions = () => getFirebaseFunctions();
  return {
    load: (input) => getSeatingBoard(functions(), input),
    openTable: (input) => openTableSession(functions(), input),
    updateLimit: (input) => updateTableGuestLimit(functions(), input),
    closeSession: async (input) => {
      const { httpsCallable } = await import("firebase/functions");
      await httpsCallable(functions(), "closeTableSession")({ sessionId: input.sessionId, mode: "NORMAL" });
    },
    clearTable: (input) => clearTable(functions(), input),
    addWaitlist: (input) => addWaitlistEntry(functions(), input),
    removeWaitlist: (input) => removeWaitlistEntry(functions(), input),
    seatWaitlist: (input) => seatWaitlistParty(functions(), input),
    confirm: (message) => window.confirm(message),
  };
}

function errorCode(error: unknown): string {
  if (typeof error === "object" && error && "code" in error && typeof error.code === "string") {
    const code = error.code;
    const slash = code.lastIndexOf("/");
    return slash >= 0 ? code.slice(slash + 1) : code;
  }
  return "";
}

function money(minor: number, currency: string, locale: Locale): string {
  const intl = locale === "he" ? "he-IL" : locale === "ar" ? "ar" : "en-US";
  try {
    return new Intl.NumberFormat(intl, { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

function minutesSince(iso: string | null): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.floor((Date.now() - at) / 60000));
}

function areaOf(table: SeatingTableView): AreaTab {
  return table.area === "INSIDE" || table.area === "PATIO" ? table.area : "UNASSIGNED";
}

export function SeatingBoard({
  restaurantId,
  branchId,
  profile,
  locale,
  dir,
  labels,
  tokenTables,
  services,
  onSetActive,
}: {
  restaurantId: string;
  branchId: string;
  profile: UserProfile;
  locale: Locale;
  dir: "rtl" | "ltr";
  labels: PlatformLabels;
  tokenTables: TableProfile[];
  services?: Partial<SeatingServices>;
  onSetActive?: (tableId: string, active: boolean) => void;
}) {
  const copy = seatingLabels(locale);
  const servicesRef = useRef(services);
  servicesRef.current = services;
  const api = { ...defaultServices(), ...services };
  const [board, setBoard] = useState<SeatingBoardSnapshot | null>(null);
  const [area, setArea] = useState<AreaTab>("INSIDE");
  const areaChosen = useRef(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingEntry, setPendingEntry] = useState<string | null>(null);
  const [guestCount, setGuestCount] = useState("");
  const [nextLimit, setNextLimit] = useState("");
  const [acknowledge, setAcknowledge] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [refreshStale, setRefreshStale] = useState(false);
  const [seatingEntryId, setSeatingEntryId] = useState<string | null>(null);
  const seatingLock = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasBoard = useRef(false);

  async function refresh() {
    const next = await api.load({ restaurantId, branchId });
    hasBoard.current = true;
    setBoard(next);
    setLoaded(true);
    setRefreshStale(false);
    setError(null);
  }

  useEffect(() => {
    if (!board || areaChosen.current) return;
    const populated = (["INSIDE", "PATIO", "UNASSIGNED"] as AreaTab[]).find((key) => board.tables.some((table) => areaOf(table) === key));
    if (populated) setArea(populated);
  }, [board]);

  useEffect(() => {
    let stop = false;
    hasBoard.current = false;
    setLoaded(false);
    setRefreshStale(false);
    setBoard(null);
    const load = () => (servicesRef.current?.load ?? defaultServices().load)({ restaurantId, branchId });
    const apply = (next: SeatingBoardSnapshot) => {
      if (stop) return;
      hasBoard.current = true;
      setBoard(next);
      setLoaded(true);
      setRefreshStale(false);
    };
    const failLoad = (caught: unknown) => {
      if (stop) return;
      setLoaded(true);
      if (hasBoard.current) setRefreshStale(true);
      else setError(messageFor(caught, seatingLabels(locale), profile.role));
    };
    void load().then(apply).catch(failLoad);
    const timer = window.setInterval(() => {
      void load().then(apply).catch(failLoad);
    }, 12000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [restaurantId, branchId, locale, profile.role]);

  const tables = board?.tables ?? [];
  const visible = tables.filter((table) => areaOf(table) === area);
  const mapped = areaUsesFloorMap(visible);
  const selected = tables.find((table) => table.id === selectedId) ?? null;
  const canSeat = maySeatParty(profile, { restaurantId, branchId });
  const showWaitlist = board?.canManageWaitlist === true;

  const tokenProfile = useMemo(() => {
    if (!selected) return null;
    return tokenTables.find((table) => table.id === selected.id) ?? {
      id: selected.id,
      restaurantId,
      branchId,
      label: selected.label,
      active: selected.active,
      area: selected.area,
      posX: selected.posX,
      posY: selected.posY,
      publicToken: selected.publicToken,
      publicTokenState: selected.publicTokenState,
    };
  }, [selected, tokenTables, restaurantId, branchId]);

  async function run(action: () => Promise<string | void>, onError?: (caught: unknown) => string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const success = await action();
      if (typeof success === "string" && success) setNotice(success);
      try {
        await refresh();
      } catch {
        setRefreshStale(true);
      }
    } catch (caught) {
      setError(onError ? onError(caught) : messageFor(caught, copy, profile.role));
    } finally {
      setBusy(false);
    }
  }

  function openFeedback(result: { sessionCreated: boolean; guestLimit?: number | null }): string {
    if (result.sessionCreated) return copy.opened;
    const limitText = typeof result.guestLimit === "number" ? `${copy.currentLimit} ${result.guestLimit}.` : copy.noGuestLimit;
    return `${copy.alreadyOpen} ${limitText}`;
  }

  function seatFeedback(result: {
    sessionCreated?: boolean;
    entryRemoved?: boolean;
    entryRetained?: boolean;
    guestLimit?: number | null;
    outcome?: "SEATED" | "TABLE_ALREADY_OPEN";
  }): string {
    if (result.outcome === "TABLE_ALREADY_OPEN" || result.sessionCreated === false) {
      const limitText = typeof result.guestLimit === "number" ? `${copy.currentLimit} ${result.guestLimit}.` : copy.noGuestLimit;
      return `${copy.waitlistKeptOpen} ${limitText}`;
    }
    if (result.entryRemoved !== true) return copy.seatIncomplete;
    return copy.opened;
  }

  function chooseTable(table: SeatingTableView) {
    if (pendingEntry && table.seatingStatus === "FREE" && table.active) {
      if (busy || seatingLock.current) return;
      const entryId = pendingEntry;
      seatingLock.current = true;
      setPendingEntry(null);
      setSeatingEntryId(entryId);
      void run(async () => seatFeedback(await api.seatWaitlist({ entryId, tableId: table.id })), waitlistFailure(copy)).finally(() => {
        seatingLock.current = false;
        setSeatingEntryId(null);
      });
      return;
    }
    setSelectedId(table.id);
    setGuestCount("");
    setNextLimit(table.session?.guestLimit ? String(table.session.guestLimit) : "");
    setAcknowledge(false);
  }

  const areas: AreaTab[] = ["INSIDE", "PATIO", ...(tables.some((table) => areaOf(table) === "UNASSIGNED") ? ["UNASSIGNED" as const] : [])];

  return (
    <section className="seating-board" dir={dir}>
      <header className="seating-head">
        <div>
          <h2>{copy.title}</h2>
          <p>{copy.intro}</p>
        </div>
        <button type="button" className="secondary-action" disabled={busy} onClick={() => void refresh().catch(() => setRefreshStale(true))}>
          {locale === "he" ? "רענון" : locale === "ar" ? "تحديث" : "Refresh"}
        </button>
      </header>
      {error ? <p className="table-entry-error" role="alert">{error}</p> : null}
      {refreshStale ? <p className="table-entry-error" role="alert">{copy.refreshStale}</p> : null}
      {notice ? <p className="table-entry-notice" role="status">{notice}</p> : null}
      {seatingEntryId ? <p className="seating-seat-hint" role="status">{copy.seating}</p> : pendingEntry ? <p className="seating-seat-hint" role="status">{copy.seatHint}</p> : null}
      {!loaded ? <div className="empty" role="status"><strong>{copy.loading}</strong></div> : null}
      {loaded && board ? <div className="seating-layout">
        <div className="seating-floor">
          <div className="seating-areas" role="tablist" aria-label={copy.title}>
            {areas.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={area === key}
                className={area === key ? "tab is-active" : "tab"}
                onClick={() => { areaChosen.current = true; setArea(key); }}
              >
                {key === "INSIDE" ? copy.inside : key === "PATIO" ? copy.patio : copy.unassigned}
              </button>
            ))}
          </div>
          <ul className="seating-legend" aria-label={copy.legend}>
            {(["FREE", "SEATED", "PAYING", "NEEDS_CLEARING", "NEEDS_ATTENTION"] as SeatingVisualStatus[]).map((status) => (
              <li key={status}><i className={`seating-swatch is-${status.toLowerCase()}`} />{copy.status[status]}</li>
            ))}
          </ul>
          {!mapped && visible.length > 0 ? <p className="muted-copy">{copy.layoutMissing}</p> : null}
          {visible.length === 0 ? <div className="empty"><strong>{copy.emptyArea}</strong></div> : (
            <div className={mapped ? "seating-map" : "seating-grid"}>
              {visible.map((table) => {
                const joined = table.session?.participantCount ?? 0;
                const limit = table.session?.guestLimit;
                const style = mapped && table.posX !== null && table.posY !== null
                  ? { left: `${table.posX}%`, top: `${table.posY}%` }
                  : undefined;
                return (
                  <button
                    key={table.id}
                    type="button"
                    className={`seating-table is-${table.seatingStatus.toLowerCase()}${selectedId === table.id ? " is-selected" : ""}${pendingEntry && table.seatingStatus === "FREE" ? " is-target" : ""}`}
                    style={style}
                    aria-pressed={selectedId === table.id}
                    onClick={() => chooseTable(table)}
                  >
                    <strong>{table.label}</strong>
                    <span>{copy.status[table.seatingStatus]}</span>
                    {limit ? <small>{joined}/{limit}</small> : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <aside className="seating-waitlist" aria-label={copy.waitlist}>
          <h3>{copy.waitlist}</h3>
          {showWaitlist ? (
            <>
              <form className="seating-wait-form" onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const form = event.currentTarget;
                void run(async () => {
                  await api.addWaitlist({
                    restaurantId,
                    branchId,
                    guestName: String(data.get("guestName") ?? ""),
                    partySize: Number(data.get("partySize") ?? 0),
                    phone: String(data.get("phone") ?? ""),
                    notes: String(data.get("notes") ?? ""),
                  });
                  form.reset();
                  return copy.addParty;
                });
              }}>
                <label className="field"><span>{copy.guestName}</span><input name="guestName" required maxLength={80} /></label>
                <label className="field"><span>{copy.partySize}</span><input name="partySize" type="number" min={1} max={40} required /></label>
                <label className="field"><span>{copy.phone}</span><input name="phone" maxLength={30} /></label>
                <label className="field"><span>{copy.notes}</span><input name="notes" maxLength={200} /></label>
                <button type="submit" className="primary-action" disabled={busy}>{copy.addParty}</button>
              </form>
              {(board?.waitlist.length ?? 0) === 0 ? <p className="muted-copy">{copy.noWait}</p> : (
                <ul className="seating-wait-list">
                  {board?.waitlist.map((entry) => (
                    <WaitRow
                      key={entry.entryId}
                      entry={entry}
                      copy={copy}
                      busy={busy}
                      pending={pendingEntry === entry.entryId || seatingEntryId === entry.entryId}
                      seatLocked={busy || seatingEntryId !== null || (pendingEntry !== null && pendingEntry !== entry.entryId)}
                      onSeat={() => {
                        if (busy || seatingLock.current || seatingEntryId || (pendingEntry && pendingEntry !== entry.entryId)) return;
                        setPendingEntry(entry.entryId);
                      }}
                      onRemove={() => void run(async () => {
                        await api.removeWaitlist({ entryId: entry.entryId });
                        return copy.remove;
                      })}
                    />
                  ))}
                </ul>
              )}
            </>
          ) : <p className="muted-copy">{copy.waitlistHostess}</p>}
        </aside>
      </div> : null}
      {selected ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => !busy && setSelectedId(null)}>
          <article
            className="modal seating-detail"
            role="dialog"
            aria-modal="true"
            aria-label={`${copy.details} ${selected.label}`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="seating-detail-head">
              <div>
                <h3>{labels.table} {selected.label}</h3>
                <p>{areaOf(selected) === "INSIDE" ? copy.inside : areaOf(selected) === "PATIO" ? copy.patio : copy.unassigned}</p>
              </div>
              <span className={`seating-status is-${selected.seatingStatus.toLowerCase()}`}>{copy.status[selected.seatingStatus]}</span>
            </header>
            <dl className="seating-facts">
              <div><dt>{copy.guests}</dt><dd>{selected.session?.seatedGuestCount ?? "—"}</dd></div>
              <div><dt>{copy.joined}</dt><dd>{selected.session ? `${selected.session.participantCount}${selected.session.guestLimit ? ` / ${selected.session.guestLimit}` : ""}` : "—"}</dd></div>
              <div><dt>{copy.limit}</dt><dd>{selected.session?.guestLimit ?? "—"}</dd></div>
              <div><dt>{copy.seatedFor}</dt><dd>{minutesSince(selected.session?.openedAt ?? null) ?? "—"} {selected.session ? copy.minutes : ""}</dd></div>
              <div><dt>{copy.balance}</dt><dd>{selected.session && selected.session.outstandingMinor > 0 ? money(selected.session.outstandingMinor, selected.session.currency, locale) : selected.session ? copy.noBill : selected.clearingOutstandingMinor > 0 ? money(selected.clearingOutstandingMinor, "ILS", locale) : "—"}</dd></div>
              <div><dt>{copy.orders}</dt><dd>{selected.session?.openOrderCount ?? 0}</dd></div>
            </dl>
            {selected.session && selected.session.participants.length > 0 ? (
              <ul className="seating-names">
                {selected.session.participants.map((person, index) => (
                  <li key={person.authUid}>{person.displayName || `${copy.unnamedGuest} ${index + 1}`}</li>
                ))}
              </ul>
            ) : null}
            {canSeat && selected.seatingStatus === "FREE" && selected.active ? (
              <form className="seating-inline" onSubmit={(event) => {
                event.preventDefault();
                const limit = Number(guestCount);
                void run(async () => openFeedback(await api.openTable({ tableId: selected.id, guestLimit: limit })));
              }}>
                <label className="field"><span>{copy.seatedGuests}</span>
                  <input type="number" min={1} max={40} required value={guestCount} onChange={(event) => setGuestCount(event.target.value)} />
                </label>
                <button type="submit" className="primary-action" disabled={busy}>{copy.open}</button>
              </form>
            ) : null}
            {!selected.active ? <p className="muted-copy">{copy.inactive}</p> : null}
            {canSeat && selected.session ? (
              <form className="seating-inline" onSubmit={(event) => {
                event.preventDefault();
                const limit = Number(nextLimit);
                if (!guestLimitChangeAllowed(limit, selected.session?.participantCount ?? 0)) {
                  setError(copy.failed);
                  return;
                }
                void run(async () => {
                  await api.updateLimit({ tableId: selected.id, guestLimit: limit });
                  return copy.limitSaved;
                });
              }}>
                <label className="field"><span>{copy.limit}</span>
                  <input type="number" min={selected.session.participantCount || 1} max={40} required value={nextLimit} onChange={(event) => setNextLimit(event.target.value)} />
                </label>
                <button type="submit" disabled={busy}>{copy.saveLimit}</button>
              </form>
            ) : null}
            <div className="device-actions">
              {canSeat && selected.session ? (
                <button type="button" disabled={busy} onClick={() => {
                  if (!api.confirm(copy.closeConfirm)) return;
                  void run(async () => {
                    await api.closeSession({ sessionId: selected.session!.sessionId });
                    return copy.closed;
                  });
                }}>{copy.closeSession}</button>
              ) : null}
              {canSeat && selected.seatingStatus === "NEEDS_CLEARING" ? (
                <form className="seating-inline" onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    await api.clearTable({ tableId: selected.id, acknowledgeUnpaid: acknowledge });
                    return copy.cleared;
                  });
                }}>
                  {selected.clearingOutstandingMinor > 0 ? (
                    <>
                      <p className="table-entry-error" role="alert">{copy.clearUnpaid}</p>
                      <label className="checkbox-field">
                        <input type="checkbox" checked={acknowledge} onChange={(event) => setAcknowledge(event.target.checked)} />
                        {copy.acknowledgeUnpaid}
                      </label>
                    </>
                  ) : null}
                  <button type="submit" className="primary-action" disabled={busy || (selected.clearingOutstandingMinor > 0 && !acknowledge)}>{copy.clear}</button>
                </form>
              ) : null}
              <button type="button" disabled title={copy.moveUnavailable}>{copy.move}</button>
              {onSetActive ? (
                <button type="button" disabled={busy} onClick={() => onSetActive(selected.id, !selected.active)}>
                  {selected.active ? labels.disable : labels.enable}
                </button>
              ) : null}
            </div>
            <p className="muted-copy">{copy.moveUnavailable}</p>
            {tokenProfile && mayManageTableEntry(profile, tokenProfile) ? (
              <div className="seating-qr">
                <h4>{copy.guestLink}</h4>
                <TableEntryCard table={tokenProfile} profile={profile} labels={labels} showHeading={false} includeOpen={false} />
              </div>
            ) : null}
            <button type="button" onClick={() => setSelectedId(null)}>{labels.cancel}</button>
          </article>
        </div>
      ) : null}
    </section>
  );
}

function WaitRow({
  entry,
  copy,
  busy,
  pending,
  seatLocked,
  onSeat,
  onRemove,
}: {
  entry: WaitlistEntryView;
  copy: ReturnType<typeof seatingLabels>;
  busy: boolean;
  pending: boolean;
  seatLocked: boolean;
  onSeat: () => void;
  onRemove: () => void;
}) {
  const waited = minutesSince(entry.createdAt);
  return (
    <li className={pending ? "is-pending" : undefined}>
      <strong>{entry.guestName}</strong>
      <span>{entry.partySize} · {waited ?? 0} {copy.minutes}</span>
      {entry.phone ? <span>{entry.phone}</span> : null}
      {entry.notes ? <span>{entry.notes}</span> : null}
      <span className="device-actions">
        <button type="button" className="primary-action" disabled={seatLocked || entry.status === "SEATING"} onClick={onSeat}>
          {pending && busy ? copy.seating : pending ? copy.seatHint : copy.seat}
        </button>
        <button type="button" disabled={busy} onClick={onRemove}>{copy.remove}</button>
      </span>
    </li>
  );
}

function errorText(error: unknown): string {
  if (typeof error === "object" && error && "message" in error && typeof error.message === "string") return error.message.toLowerCase();
  return "";
}

function messageFor(error: unknown, copy: ReturnType<typeof seatingLabels>, role: UserProfile["role"]): string {
  const code = errorCode(error);
  const text = errorText(error);
  if (code === "permission-denied" || code === "unauthenticated") return copy.denied;
  if (code === "resource-exhausted") return copy.full;
  if (text.includes("not cleared") || text.includes("was not cleared")) return copy.clearUnpaid;
  if (text.includes("outstanding balance") || text.includes("unpaid")) {
    return role === "HOSTESS" || role === "WAITER" ? copy.closeNeedsManager : copy.balanceBlocksClose;
  }
  if (text.includes("open order")) {
    return role === "HOSTESS" || role === "WAITER" ? copy.closeNeedsManager : copy.ordersBlockClose;
  }
  if (text.includes("already open")) return copy.alreadyOpen;
  if (text.includes("already being seated") || text.includes("no longer waiting")) return copy.alreadySeating;
  return copy.failed;
}

function waitlistFailure(copy: ReturnType<typeof seatingLabels>): (error: unknown) => string {
  return (error) => {
    const code = errorCode(error);
    const text = errorText(error);
    if (code === "permission-denied" || code === "unauthenticated") return copy.denied;
    if (text.includes("already being seated") || text.includes("no longer waiting")) return copy.alreadySeating;
    if (text.includes("already open")) return copy.waitlistKeptOpen;
    if (code === "failed-precondition" || code === "not-found") return copy.keptWaitlist;
    return copy.failed;
  };
}

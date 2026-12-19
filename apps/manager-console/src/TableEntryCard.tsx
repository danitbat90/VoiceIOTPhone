import {
  copyGuestEntryUrl,
  guestTableEntryUrl,
  issueTableEntryToken,
  openTableSession,
  mayManageTableEntry,
  maySeatParty,
  tableEntryControls,
  tableEntryPresence,
  type TableEntryTokenAction,
  type TableEntryTokenResult,
  type TableProfile,
  type UserProfile,
} from "@voice-iot-waiter/firebase-data";
import { useEffect, useRef, useState } from "react";
import { entryQrSvg } from "./entryQr";
import { getFirebaseFunctions } from "./firebase";
import type { PlatformLabels } from "./platformLabels";
import { downloadBytes, tableQrPdf } from "./qrPdf";

export interface TableEntryServices {
  origin: string;
  issue: (input: { tableId: string; action: TableEntryTokenAction }) => Promise<TableEntryTokenResult>;
  openTable: (input: { tableId: string; guestLimit: number }) => Promise<{ sessionId: string; sessionCreated: boolean }>;
  copyText: (value: string) => Promise<void>;
  createQrSvg: (url: string) => Promise<string>;
  confirm: (message: string) => boolean;
  print: () => void;
  downloadPdf: (filename: string, bytes: Uint8Array) => void;
  buildPdf: (pages: Array<{ title: string; svg: string }>) => Promise<Uint8Array>;
}

function openFailureText(error: unknown, labels: PlatformLabels): string {
  const code = typeof error === "object" && error && "code" in error && typeof error.code === "string" ? error.code : "";
  if (code.endsWith("permission-denied") || code.endsWith("unauthenticated")) return labels.tableOpenDenied;
  return labels.tableOpenFailed;
}

function failureText(error: unknown, labels: PlatformLabels): string {
  const code = typeof error === "object" && error && "code" in error && typeof error.code === "string" ? error.code : "";
  if (code.endsWith("permission-denied") || code.endsWith("unauthenticated")) return labels.entryDenied;
  return labels.entryFailed;
}

function successText(action: TableEntryTokenAction, replaced: boolean, labels: PlatformLabels): string {
  if (action === "issue") return replaced ? labels.entryReplaced : labels.entryIssued;
  if (action === "disable") return labels.entryDisabledDone;
  if (action === "enable") return labels.entryEnabledDone;
  return labels.entryRevokedDone;
}

export function TableEntryCard({
  table,
  branchName,
  profile,
  labels,
  services,
  showHeading = true,
  includeOpen = true,
}: {
  table: TableProfile;
  branchName?: string;
  profile: Pick<UserProfile, "role" | "active" | "restaurantIds" | "restaurantId" | "branchId">;
  labels: PlatformLabels;
  services?: Partial<TableEntryServices>;
  showHeading?: boolean;
  includeOpen?: boolean;
}) {
  const origin = services?.origin ?? window.location.origin;
  const createQrSvg = services?.createQrSvg ?? entryQrSvg;
  const issue = services?.issue ?? ((input: { tableId: string; action: TableEntryTokenAction }) => issueTableEntryToken(getFirebaseFunctions(), input));
  const openTable = services?.openTable ?? ((input: { tableId: string; guestLimit: number }) => openTableSession(getFirebaseFunctions(), input));
  const copyText = services?.copyText ?? (async (value: string) => {
    if (!navigator.clipboard?.writeText) throw new Error("copy-unavailable");
    await navigator.clipboard.writeText(value);
  });
  const confirm = services?.confirm ?? ((message: string) => window.confirm(message));
  const print = services?.print ?? (() => window.print());
  const downloadPdf = services?.downloadPdf ?? ((filename: string, bytes: Uint8Array) => downloadBytes(filename, bytes, "application/pdf"));
  const buildPdf = services?.buildPdf ?? tableQrPdf;

  const [pending, setPending] = useState<TableEntryTokenResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rendered, setRendered] = useState<{ url: string; svg: string | null } | null>(null);
  const [guestLimit, setGuestLimit] = useState("");
  const busyRef = useRef(false);

  const allowed = mayManageTableEntry(profile, table);
  const canOpen = includeOpen && maySeatParty(profile, table);
  const caughtUp = Boolean(pending
    && table.publicTokenState === pending.publicTokenState
    && (pending.publicToken == null || table.publicToken === pending.publicToken));
  const publicToken = !pending || caughtUp ? table.publicToken : (pending.publicToken ?? table.publicToken);
  const publicTokenState = !pending || caughtUp ? table.publicTokenState : pending.publicTokenState;
  const presence = allowed ? tableEntryPresence({ publicToken, publicTokenState }) : "NONE";
  const controls = tableEntryControls(presence);
  const url = allowed && publicToken ? guestTableEntryUrl(origin, publicToken) : null;
  const qr = rendered?.url === url ? rendered.svg : null;
  const qrFailed = controls.showQr && rendered?.url === url && !qr;

  useEffect(() => {
    if (caughtUp) setPending(null);
  }, [caughtUp]);

  useEffect(() => {
    if (!allowed || !controls.showQr || !url) {
      setRendered(null);
      return;
    }
    let cancelled = false;
    void createQrSvg(url).then((svg) => {
      if (!cancelled) setRendered({ url, svg });
    }).catch(() => {
      if (!cancelled) setRendered({ url, svg: null });
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, controls.showQr, url, createQrSvg]);

  if (!allowed && !canOpen) return null;

  const statusLabel = presence === "ACTIVE"
    ? labels.entryActive
    : presence === "DISABLED"
      ? labels.entryDisabled
      : presence === "REVOKED"
        ? labels.entryRevoked
        : labels.entryNone;

  async function openVisit() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const limit = Number(guestLimit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 40) {
        setError(labels.guestLimitInvalid);
        busyRef.current = false;
        setBusy(false);
        return;
      }
      const result = await openTable({ tableId: table.id, guestLimit: limit });
      setNotice(result.sessionCreated ? labels.tableOpened : labels.tableAlreadyOpen);
    } catch (caught) {
      setError(openFailureText(caught, labels));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function run(action: TableEntryTokenAction) {
    if (busyRef.current) return;
    const replaced = action === "issue" && presence !== "NONE";
    if (replaced && !confirm(labels.entryReplaceConfirm)) return;
    if (action === "revoke" && !confirm(labels.entryRevokeConfirm)) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await issue({ tableId: table.id, action });
      const expected = action === "revoke" ? "REVOKED" : action === "disable" ? "DISABLED" : "ACTIVE";
      if (result.tableId !== table.id || result.publicTokenState !== expected
        || (action === "issue" && (!result.publicToken || result.publicToken === publicToken || !guestTableEntryUrl(origin, result.publicToken)))) {
        throw new Error(labels.entryFailed);
      }
      setPending(result);
      setNotice(successText(action, replaced, labels));
    } catch (caught) {
      setError(failureText(caught, labels));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function copy() {
    if (!url || busy) return;
    setError(null);
    try {
      await copyGuestEntryUrl(url, copyText);
      setNotice(labels.entryCopied);
    } catch {
      setError(labels.entryCopyFailed);
    }
  }

  function printSheet(event: React.MouseEvent<HTMLButtonElement>) {
    const sheet = event.currentTarget.closest(".table-entry-sheet");
    document.querySelectorAll(".table-entry-sheet.is-print-target").forEach((node) => node.classList.remove("is-print-target"));
    sheet?.classList.add("is-print-target");
    print();
  }

  async function downloadQrPdf() {
    if (!qr || busy) return;
    setError(null);
    try {
      const bytes = await buildPdf([{ title: `${labels.table} ${table.label}`, svg: qr }]);
      downloadPdf(`table-${table.label}.pdf`, bytes);
      setNotice(labels.entryQrLabel);
    } catch {
      setError(labels.entryFailed);
    }
  }

  return (
    <section className="table-entry-sheet" aria-label={`${labels.table} ${table.label}`}>
      <div className="table-entry-heading">
        {showHeading ? (
          <div>
            <h3>{labels.table} {table.label}</h3>
            {branchName ? <p>{branchName}</p> : null}
          </div>
        ) : <div />}
        {allowed && <span className={presence === "ACTIVE" ? "status-chip online" : presence === "NONE" ? "status-chip offline" : "status-chip disabled"}>
          {statusLabel}
        </span>}
      </div>
      {presence === "DISABLED" ? <p className="muted-copy">{labels.entryPaused}</p> : null}
      {presence === "REVOKED" ? <p className="muted-copy">{labels.entryClosed}</p> : null}
      {controls.showUrl && url ? (
        <p className="table-entry-url">
          <a href={url}>{url}</a>
        </p>
      ) : null}
      {controls.showQr && qr ? (
        <div className="table-entry-qr" role="img" aria-label={labels.entryQrLabel} dangerouslySetInnerHTML={{ __html: qr }} />
      ) : null}
      {qrFailed ? <p className="table-entry-error" role="alert">{labels.entryQrLabel}: {labels.entryFailed}</p> : null}
      {notice && !qrFailed ? <p className="table-entry-notice" role="status">{notice}</p> : null}
      {error ? <p className="table-entry-error" role="alert">{error}</p> : null}
      <div className="device-actions table-entry-actions">
        {canOpen ? (
          <>
            <label className="field table-entry-limit">
              <span>{labels.seatedGuests}</span>
              <input
                name="guestLimit"
                type="number"
                min={1}
                max={40}
                inputMode="numeric"
                value={guestLimit}
                onChange={(event) => setGuestLimit(event.target.value)}
              />
            </label>
            <button type="button" className="primary-action" disabled={busy} onClick={() => void openVisit()}>
              {labels.openTable}
            </button>
          </>
        ) : null}
        {allowed && controls.canIssue ? (
          <button type="button" className="primary-action" disabled={busy} onClick={() => void run("issue")}>
            {busy ? labels.entryWorking : labels.entryIssue}
          </button>
        ) : null}
        {controls.canReplace ? (
          <button type="button" disabled={busy} onClick={() => void run("issue")}>
            {busy ? labels.entryWorking : labels.entryReplace}
          </button>
        ) : null}
        {controls.canDisable ? (
          <button type="button" disabled={busy} onClick={() => void run("disable")}>{labels.entryDisableLink}</button>
        ) : null}
        {controls.canEnable ? (
          <button type="button" disabled={busy} onClick={() => void run("enable")}>{labels.entryEnableLink}</button>
        ) : null}
        {controls.canRevoke ? (
          <button type="button" className="danger-action" disabled={busy} onClick={() => void run("revoke")}>{labels.entryRevoke}</button>
        ) : null}
        {controls.showUrl && url ? (
          <button type="button" disabled={busy} onClick={() => void copy()}>{labels.entryCopy}</button>
        ) : null}
        {controls.showQr && qr ? (
          <>
            <button type="button" disabled={busy} onClick={printSheet}>{labels.entryPrint}</button>
            <a download={`table-${table.label}.svg`} href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}`}>
              {labels.entryQrLabel} · SVG
            </a>
            <button type="button" disabled={busy} onClick={() => void downloadQrPdf()}>
              {labels.entryQrLabel} · PDF
            </button>
          </>
        ) : null}
      </div>
    </section>
  );
}

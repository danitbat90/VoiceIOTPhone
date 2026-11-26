import {
  appendConversationInternalNote,
  appendConversationInternalNoteAndResume,
  appendStaffConversationMessage,
  closeConversationSession,
  resumeConversationWithAi,
  subscribeBranchOrderDrafts,
  subscribeConversationAgentRuns,
  subscribeConversationInternalNotes,
  subscribeConversationMessages,
  subscribeConversationSessions,
  subscribeGuestMenuThreads,
  subscribeOpenTableVisits,
  subscribeOrderDrafts,
  takeOverConversation,
  isVoiceTranscriptScrubbed,
  type AgentRunDebug,
  type ConversationAgentStatus,
  type ConversationInternalNote,
  type ConversationMessage,
  type ConversationSession,
  type GuestMenuThreadView,
  type OpenTableVisit,
  type OrderDraft,
  type TableProfile,
} from "@voice-iot-waiter/firebase-data";
import { useEffect, useMemo, useRef, useState } from "react";
import { getDb } from "./firebase";

interface Props { restaurantId: string; branchId?: string | null; tables: TableProfile[]; locale: string; profileUid: string; }
function agentLabel(status: ConversationAgentStatus, he: boolean): string {
  if (status === "WAITING") return he ? "ממתין לסוכן" : "Waiting for agent";
  if (status === "RESPONDING") return he ? "הסוכן מגיב" : "Agent responding";
  if (status === "NEEDS_HUMAN") return he ? "נדרשת התערבות" : "Needs human";
  if (status === "ERROR") return he ? "שגיאת סוכן" : "Agent error";
  return he ? "מוכן" : "Ready";
}
function controlLabel(session: ConversationSession, he: boolean): string {
  if (session.controlMode === "HUMAN_ACTIVE") return he ? "מנהל בשיחה" : "Human active";
  if (session.controlMode === "PAUSED") return he ? "AI מושהה" : "AI paused";
  return he ? "AI פעיל" : "AI active";
}
function sessionStatusLabel(session: ConversationSession, he: boolean): string {
  if (session.status === "CLOSED") return he ? "סגורה" : "Closed";
  if (session.status === "SUMMARIZED") return he ? "סוכמה" : "Summarized";
  return he ? "פעילה" : "Active";
}
function timeLabel(iso: string | null, locale: string): string {
  if (!iso) return "—"; const date = new Date(iso); if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-US", { hour: "2-digit", minute: "2-digit" }).format(date);
}
function latencyLabel(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return "—";
  if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`;
  return `${(milliseconds / 1000).toFixed(1)} s`;
}
function messageName(message: ConversationMessage, he: boolean): string {
  if (message.role === "GUEST") return he ? "אורח" : "Guest";
  if (message.role === "ASSISTANT") return "AI Waiter";
  if (message.role === "STAFF") return he ? "צוות" : "Staff";
  return he ? "מערכת" : "System";
}
function GroundingSources({ message, he }: { message: ConversationMessage; he: boolean }) {
  if (message.role !== "ASSISTANT" || !message.grounding?.length) return null;
  return <div className="grounding-sources" aria-label={he ? "מקורות תשובת AI" : "AI response sources"}>
    <span className={`grounding-status ${String(message.groundingStatus ?? "GROUNDED").toLowerCase()}`}>
      {message.groundingStatus === "NEEDS_HUMAN" ? (he ? "דורש אימות אנושי" : "Needs human verification")
        : message.groundingStatus === "NEEDS_CLARIFICATION" ? (he ? "נדרש בירור" : "Needs clarification")
          : (he ? "מבוסס מקורות" : "Grounded")}
    </span>
    {message.grounding.map((evidence) => <span key={evidence.evidenceId} className={`grounding-chip trust-${evidence.trust.toLowerCase()}`} title={`${evidence.source} · ${evidence.sourceId}`}>
      <b>{evidence.trust === "CANONICAL" ? (he ? "מקור קנוני" : "Canonical") : evidence.trust === "SESSION" ? (he ? "זיכרון שיחה" : "Session") : (he ? "ידע מסייע" : "Advisory")}</b>
      {evidence.label}
    </span>)}
  </div>;
}
function MessageBody({ message, he }: { message: ConversationMessage; he: boolean }) {
  const language = message.detectedLanguage || message.originalLanguage || message.responseLanguage;
  return <div className="message-localization">
    <div className="message-language-line">
      {message.channel === "VOICE" ? <span>🎤</span> : null}
      <span>{language ? language.toUpperCase() : "—"}</span>
      {message.translationStatus === "PENDING" ? <small>{he ? "מתרגם…" : "translating…"}</small> : null}
    </div>
    <p>{isVoiceTranscriptScrubbed(message)
      ? (he ? "תמליל קולי לא נשמר לפי הגדרות הפרטיות." : "Voice transcript was not retained under the restaurant privacy settings.")
      : (message.originalText || message.content)}</p>
    {message.staffTranslation?.text ? <div className="message-translation"><strong>{he ? "תרגום לצוות" : "Staff translation"} · {message.staffTranslation.language.toUpperCase()}</strong><p>{message.staffTranslation.text}</p></div> : null}
    {message.role === "STAFF" && message.guestTranslation?.text ? <div className="message-translation"><strong>{he ? "נמסר לאורח" : "Guest delivery"} · {message.guestTranslation.language.toUpperCase()}</strong><p>{message.guestTranslation.text}</p></div> : null}
    {message.translationStatus === "ERROR" && message.translationError ? <small className="summary-warning">{message.translationError}</small> : null}
  </div>;
}

function OrderSummary({ order, he }: { order: OrderDraft | null; he: boolean }) {
  if (!order) return <div className="conversation-empty-card"><strong>{he ? "אין עדיין טיוטת הזמנה" : "No order draft yet"}</strong><p>{he ? "ה־AI יעדכן כאן הזמנה רק דרך פעולות מאומתות." : "The AI layer will update this through validated actions only."}</p></div>;
  return <div className="conversation-order-card">
    <div className="conversation-order-heading"><strong>{he ? "טיוטת הזמנה" : "Order draft"}</strong><span className="status-chip online">{order.status}</span></div>
    <div className="conversation-order-lines">{order.items.map((line) => <div key={line.lineId} className="conversation-order-line"><span>{line.quantity}× {line.name}{line.modifiers?.length ? <small>{line.modifiers.map((m) => m.optionName).join(" · ")}</small> : null}{line.specialInstructions ? <small>{line.specialInstructions}</small> : null}</span><strong>{line.lineTotal} {order.currency}</strong></div>)}</div>
    <div className="conversation-order-total"><span>{he ? "סה״כ" : "Subtotal"}</span><strong>{order.subtotal} {order.currency}</strong></div>
  </div>;
}

export function ConversationsPanel({ restaurantId, branchId, tables, locale, profileUid }: Props) {
  const he = locale === "he";
  const [sessions, setSessions] = useState<ConversationSession[]>([]); const [orders, setOrders] = useState<OrderDraft[]>([]);
  const [visits, setVisits] = useState<OpenTableVisit[]>([]);
  const [phoneThreads, setPhoneThreads] = useState<GuestMenuThreadView[]>([]);
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null); const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [notes, setNotes] = useState<ConversationInternalNote[]>([]);
  const [agentRuns, setAgentRuns] = useState<AgentRunDebug[]>([]); const [reply, setReply] = useState(""); const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const messageEndRef = useRef<HTMLDivElement | null>(null);
  const selectedDeviceId = useRef<string | null>(null);
  selectedDeviceId.current = selectedId;

  useEffect(() => subscribeConversationSessions(getDb(), { restaurantId, branchId }, (rows) => { setSessions(rows); setSelectedId((current) => current && rows.some((row) => row.id === current) ? current : null); }, (err) => setError(err.message)), [restaurantId, branchId]);
  useEffect(() => subscribeOpenTableVisits(getDb(), { restaurantId, branchId }, (rows) => {
    setVisits(rows);
    setSelectedVisitId((current) => {
      if (current && rows.some((row) => row.id === current)) return current;
      if (selectedDeviceId.current) return null;
      return rows[0]?.id ?? null;
    });
  }, (err) => setError(err.message)), [restaurantId, branchId]);
  useEffect(() => branchId ? subscribeBranchOrderDrafts(getDb(), restaurantId, branchId, setOrders, (err) => setError(err.message)) : subscribeOrderDrafts(getDb(), restaurantId, setOrders, (err) => setError(err.message)), [restaurantId, branchId]);
  useEffect(() => {
    setPhoneThreads([]);
    const visit = visits.find((row) => row.id === selectedVisitId);
    if (!visit) return undefined;
    return subscribeGuestMenuThreads(getDb(), {
      sessionId: visit.id,
      restaurantId: visit.restaurantId,
      branchId: visit.branchId,
    }, setPhoneThreads, (err) => setError(err.message));
  }, [selectedVisitId, visits]);
  useEffect(() => {
    setMessages([]); setNotes([]); setAgentRuns([]); if (!selectedId || selectedVisitId) return undefined;
    const stopMessages = subscribeConversationMessages(
      getDb(),
      selectedId,
      setMessages,
      (err) => setError(err.message),
      { restaurantId, branchId },
    );
    const stopNotes = subscribeConversationInternalNotes(getDb(), selectedId, setNotes, (err) => setError(err.message));
    const stopRuns = subscribeConversationAgentRuns(getDb(), selectedId, setAgentRuns, (err) => setError(err.message));
    return () => { stopMessages(); stopNotes(); stopRuns(); };
  }, [selectedId, selectedVisitId, restaurantId, branchId]);

  const tableMap = useMemo(() => new Map(tables.map((table) => [table.id, table.label])), [tables]);
  const selected = selectedVisitId ? null : (sessions.find((session) => session.id === selectedId) ?? null);
  const selectedVisit = visits.find((visit) => visit.id === selectedVisitId) ?? null;
  const phoneMessages = phoneThreads.flatMap((thread) => thread.messages);
  useEffect(() => { messageEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" }); }, [messages.length, phoneMessages.length, selectedId, selectedVisitId]);
  const selectedOrder = selected ? orders.find((order) => order.id === selected.orderDraftId || order.conversationSessionId === selected.id) ?? null : null;
  const activeCount = sessions.filter((session) => session.status === "ACTIVE").length + visits.length;
  function selectVisit(visitId: string) {
    setSelectedId(null);
    setSelectedVisitId(visitId);
  }
  function selectDeviceSession(sessionId: string) {
    setSelectedVisitId(null);
    setSelectedId(sessionId);
  }
  const needsHumanCount = sessions.filter((session) => session.controlMode === "HUMAN_ACTIVE" || session.agentStatus === "NEEDS_HUMAN" || session.agentStatus === "ERROR").length;

  async function run(action: () => Promise<unknown>) { setBusy(true); setError(null); try { await action(); } catch (err) { setError(err instanceof Error ? err.message : "Conversation action failed."); } finally { setBusy(false); } }
  async function sendReply(event: React.SyntheticEvent, returnToAi: boolean) {
    event.preventDefault(); if (!selected || !reply.trim()) return;
    const content = reply; await run(async () => { await appendStaffConversationMessage(getDb(), { sessionId: selected.id, actorId: profileUid, content, returnToAi }); setReply(""); });
  }
  async function saveInstruction(event: React.SyntheticEvent, returnToAi = false) {
    event.preventDefault(); if (!selected || !instruction.trim()) return;
    const content = instruction;
    await run(async () => {
      if (returnToAi) {
        await appendConversationInternalNoteAndResume(getDb(), { sessionId: selected.id, actorId: profileUid, content });
      } else {
        await appendConversationInternalNote(getDb(), { sessionId: selected.id, actorId: profileUid, content });
      }
      setInstruction("");
    });
  }

  return <section className="conversations-console">
    <div className="conversation-console-heading"><div><p className="eyebrow">AI / CONVERSATIONS</p><h2>{he ? "שיחות" : "Conversations"}</h2><p>{he ? "שולחן פתוח הוא אורח שנכנס מהטלפון. השיחה שלו עם המלצרית מופיעה כאן." : "An open table is a guest who joined from their phone. Their waiter conversation appears here."}</p></div><div className="conversation-kpis"><span><strong>{activeCount}</strong>{he ? " פעילות" : " active"}</span><span className={needsHumanCount ? "attention" : ""}><strong>{needsHumanCount}</strong>{he ? " בטיפול אנושי" : " human attention"}</span></div></div>
    {error && <div className="notice error">{error}</div>}
    <div className="conversation-workspace">
      <aside className="conversation-list">
        <div className="conversation-list-title"><strong>{he ? "שולחנות פתוחים" : "Open tables"}</strong><span>{visits.length}</span></div>
        {visits.length === 0 ? <div className="conversation-list-empty">{he ? "אין כרגע שולחן פתוח מהטלפון." : "No phone table is open right now."}</div> : visits.map((visit) => {
          const label = tableMap.get(visit.tableId) || visit.tableLabel || visit.tableId;
          return <button type="button" key={visit.id} className={selectedVisitId === visit.id ? "conversation-row is-selected" : "conversation-row"} onClick={() => selectVisit(visit.id)}><div className="conversation-row-top"><strong>{he ? "שולחן" : "Table"} {label}</strong><span>{timeLabel(visit.openedAt, locale)}</span></div><p>{he ? "אורח בטלפון" : "Guest on a phone"}</p><div className="conversation-row-meta"><span className="conversation-state active">{he ? "פתוח" : "Open"}</span></div></button>;
        })}
        {sessions.length > 0 && <div className="conversation-list-title"><strong>{he ? "שיחות ממכשיר" : "Device conversations"}</strong><span>{sessions.length}</span></div>}
        {sessions.map((session) => <button type="button" key={session.id} className={!selectedVisitId && selectedId === session.id ? "conversation-row is-selected" : "conversation-row"} onClick={() => selectDeviceSession(session.id)}><div className="conversation-row-top"><strong>{he ? "שולחן" : "Table"} {tableMap.get(session.tableId) ?? session.tableId}</strong><span>{timeLabel(session.lastMessageAt ?? session.createdAt, locale)}</span></div><p>{session.lastMessagePreview || (he ? "שיחה חדשה" : "New conversation")}</p><div className="conversation-row-meta"><span className={`conversation-state ${session.status.toLowerCase()}`}>{sessionStatusLabel(session, he)}</span><span className={`control-state ${session.controlMode.toLowerCase()}`}>{controlLabel(session, he)}</span></div></button>)}
      </aside>

      <main className="conversation-thread-panel">{selectedVisit ? <>
        <div className="conversation-thread-heading"><div><h3>{he ? "שולחן" : "Table"} {tableMap.get(selectedVisit.tableId) || selectedVisit.tableLabel || selectedVisit.tableId}</h3><p>{he ? "פתוח מהטלפון" : "Open from a phone"} · {phoneMessages.length} {he ? "הודעות" : "messages"}</p></div></div>
        <div className="conversation-agent-banner mode-ai_active"><span className="agent-orb idle" /><div className="agent-banner-copy"><strong>{he ? "שיחת טלפון" : "Phone conversation"}</strong><p>{he ? "האורח מדבר עם המלצרית בטלפון. ההודעות מתעדכנות כאן." : "The guest is talking with the waiter on their phone. Messages update here."}</p></div></div>
        <div className="conversation-messages">{phoneMessages.length === 0 ? <div className="conversation-placeholder compact">{he ? "השולחן פתוח. עדיין אין הודעות." : "The table is open. No messages yet."}</div> : phoneMessages.map((message, index) => <article key={`${message.role}-${index}`} className={`conversation-message role-${message.role.toLowerCase()}`}><div className="conversation-message-meta"><strong>{message.role === "GUEST" ? (he ? "אורח" : "Guest") : "AI Waiter"}</strong></div><p>{message.text}</p></article>)}<div ref={messageEndRef} aria-hidden /></div>
      </> : !selected ? <div className="conversation-placeholder"><strong>{he ? "בחרי שולחן פתוח" : "Select an open table"}</strong></div> : <>
        <div className="conversation-thread-heading"><div><h3>{he ? "שולחן" : "Table"} {tableMap.get(selected.tableId) ?? selected.tableId}</h3><p>{sessionStatusLabel(selected, he)} · {controlLabel(selected, he)} · {selected.messageCount} {he ? "הודעות" : "messages"}</p></div>{selected.status !== "CLOSED" && <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => closeConversationSession(getDb(), selected.id))}>{he ? "סגירת שיחה" : "Close conversation"}</button>}</div>
        <div className={`conversation-agent-banner mode-${selected.controlMode.toLowerCase()}`}><span className={`agent-orb ${selected.agentStatus.toLowerCase()}`} /><div className="agent-banner-copy"><strong>{controlLabel(selected, he)} · {agentLabel(selected.agentStatus, he)}</strong><p>{selected.controlMode === "AI_ACTIVE" ? (he ? "ה־AI פעיל. מעבר לנציג מבטל כל turn ישן שעדיין רץ." : "AI is active. Taking over supersedes any older in-flight turn.") : (he ? "הצוות שולט בשיחה. המשך עם AI ייצור turn חדש מההודעה הציבורית האחרונה, עם כל ההיסטוריה וההוראות הפנימיות." : "Staff owns the conversation. Continue with AI starts a fresh turn from the latest public message with full history and internal instructions.")}</p></div>{selected.status === "ACTIVE" && <div className="handoff-actions">{selected.controlMode === "AI_ACTIVE" ? <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => takeOverConversation(getDb(), { sessionId: selected.id, actorId: profileUid }))}>{he ? "מעבר לנציג" : "Take over"}</button> : <button type="button" className="primary-action" disabled={busy} onClick={() => void run(() => resumeConversationWithAi(getDb(), { sessionId: selected.id, actorId: profileUid }))}>{he ? "המשך עם AI" : "Continue with AI"}</button>}</div>}</div>
        <div className="conversation-messages">{messages.length === 0 ? <div className="conversation-placeholder compact">{he ? "אין הודעות בשיחה." : "No messages in this conversation."}</div> : messages.map((message) => <article key={message.id} className={`conversation-message role-${message.role.toLowerCase()}`}><div className="conversation-message-meta"><strong>{messageName(message, he)}</strong><span>{timeLabel(message.createdAt, locale)}</span></div><MessageBody message={message} he={he} /><GroundingSources message={message} he={he} /></article>)}<div ref={messageEndRef} aria-hidden /></div>
        {selected.status === "ACTIVE" && <form className="manual-reply" onSubmit={(event) => void sendReply(event, false)}><div><span className="manual-label">{he ? "תשובה לאורח" : "REPLY TO GUEST"}</span><input value={reply} onChange={(event) => setReply(event.target.value)} placeholder={he ? "כתבי תשובה שהאורח יראה…" : "Write a public reply to the guest…"} maxLength={4000} /></div><div className="reply-actions"><button type="submit" className="secondary-action" disabled={busy || !reply.trim()}>{he ? "שליחה והישארות" : "Send & stay"}</button><button type="button" className="primary-action" disabled={busy || !reply.trim()} onClick={(event) => void sendReply(event, true)}>{he ? "שליחה וחזרה ל־AI" : "Send & return to AI"}</button></div></form>}
      </>}</main>

      <aside className="conversation-context-panel">
        <div className="context-card"><span className="context-label">CONTROL</span><dl><div><dt>{he ? "שליטה" : "Mode"}</dt><dd>{selected ? controlLabel(selected, he) : "—"}</dd></div><div><dt>Revision</dt><dd>{selected?.controlRevision ?? "—"}</dd></div><div><dt>{he ? "מנהל פעיל" : "Human owner"}</dt><dd>{selected?.humanOwnerId?.slice(0, 12) ?? "—"}</dd></div></dl></div>
        <div className="context-card ai-instruction-card"><span className="context-label">{he ? "INSTRUCT AI · פנימי" : "INSTRUCT AI · INTERNAL"}</span><p>{he ? "ההערות אינן מוצגות ללקוח. שמירת הוראה בלבד עוצרת turn קיים ומעבירה לשליטה אנושית; שמירה והמשך יוצרת turn AI חדש עם ההוראה." : "These notes are hidden from the guest. Saving only supersedes any in-flight turn and keeps human control; save & continue starts a fresh AI turn with the instruction."}</p>{notes.length > 0 && <div className="internal-note-list">{notes.slice(-4).map((note) => <div key={note.id} className="internal-note"><span>{timeLabel(note.createdAt, locale)}</span><p>{note.content}</p></div>)}</div>}{selected?.status === "ACTIVE" && <form className="instruction-form" onSubmit={(event) => void saveInstruction(event, false)}><textarea value={instruction} onChange={(event) => setInstruction(event.target.value)} placeholder={he ? "לדוגמה: אל תציע מנות עם קשיו; תמשיך להציע חלופות." : "Example: Avoid cashew dishes and keep offering alternatives."} maxLength={2000} rows={3} /><div className="reply-actions"><button type="submit" className="secondary-action" disabled={busy || !instruction.trim()}>{he ? "שמירת הוראה" : "Save AI note"}</button><button type="button" className="primary-action" disabled={busy || !instruction.trim()} onClick={(event) => void saveInstruction(event, true)}>{he ? "שמירה והמשך עם AI" : "Save & continue with AI"}</button></div></form>}</div>
        <div className="context-card agent-debug-card"><span className="context-label">AGENT DEBUG</span>{agentRuns.length === 0 ? <p>{he ? "עדיין אין Agent runs." : "No agent runs yet."}</p> : <div className="agent-debug-list">{agentRuns.slice(0, 5).map((runRow) => <div className="agent-debug-run" key={runRow.id}><div><strong>{runRow.status}</strong><span>{runRow.triggerType}</span></div><small>{runRow.provider || "—"}{runRow.model ? ` · ${runRow.model}` : ""} · calls {runRow.providerCallCount} · provider {latencyLabel(runRow.providerLatencyMs)} · tools {runRow.toolRounds} · actions {runRow.actionCount} · temp {runRow.temperature ?? "—"}</small>{runRow.recoveryAttempts || runRow.combinedCompatibilityFallbacks ? <small>Recovery {runRow.recoveryAttempts} · compatibility fallbacks {runRow.combinedCompatibilityFallbacks}</small> : null}{runRow.modelFallbackCount || runRow.modelCooldownSkips ? <small>Model fallbacks {runRow.modelFallbackCount} · cooldown skips {runRow.modelCooldownSkips}</small> : null}{runRow.menuCatalogCacheStatus !== "UNUSED" ? <small>Menu cache: {runRow.menuCatalogCacheStatus.toLowerCase()} · age {latencyLabel(runRow.menuCatalogCacheAgeMs)}</small> : null}{runRow.combinedStructuredOutput ? <small>Gemini tools + structured output combined</small> : null}{runRow.toolTrace.length ? <small>Tool trace: {runRow.toolTrace.map((tool) => tool.name).join(" → ")}</small> : null}{runRow.groundingStatus ? <small>Grounding: {runRow.groundingStatus}</small> : null}{runRow.safetyIntervention ? <small className="summary-warning">Safety: {runRow.safetyIntervention}</small> : null}{runRow.error ? <small className="summary-warning">{runRow.error}</small> : null}{runRow.grounding.length ? <div className="agent-debug-evidence">{runRow.grounding.map((entry) => <span key={entry.evidenceId} className={`grounding-chip trust-${entry.trust.toLowerCase()}`} title={entry.sourceId}>{entry.trust} · {entry.label}</span>)}</div> : null}</div>)}</div>}</div>
        <div className="context-card"><span className="context-label">SESSION / LANGUAGE</span><dl><div><dt>{he ? "ערוץ התחלה" : "Initial channel"}</dt><dd>{selected?.channel ?? "—"}</dd></div><div><dt>{he ? "שפת התחלה" : "Initial language"}</dt><dd>{selected?.language ?? "—"}</dd></div><div><dt>{he ? "שפת אורח נוכחית" : "Current guest language"}</dt><dd>{selected?.currentGuestLanguage ?? "—"}</dd></div><div><dt>{he ? "שפה אחרונה שזוהתה" : "Last detected"}</dt><dd>{selected?.lastDetectedLanguage ?? "—"}</dd></div><div><dt>{he ? "שפת צוות" : "Staff language"}</dt><dd>{selected?.staffLanguage ?? "—"}</dd></div><div><dt>{he ? "מצב שפה" : "Language mode"}</dt><dd>{selected?.languageMode ?? "—"}</dd></div><div><dt>Device</dt><dd>{selected?.deviceId?.slice(0, 12) ?? "—"}</dd></div></dl></div>
        <div className="context-card"><span className="context-label">SUMMARY</span><p>{selected?.summary.summaryText || (he ? "הסיכום ייווצר בשכבת ה־AI." : "The AI layer will populate the summary.")}</p>{selected?.summary.guestCount ? <p><strong>{he ? "מספר אורחים:" : "Guests:"}</strong> {selected.summary.guestCount}</p> : null}{selected?.summary.allergies.length ? <p><strong>{he ? "אלרגיות:" : "Allergies:"}</strong> {selected.summary.allergies.join(", ")}</p> : null}{selected?.summary.dietaryRequirements.length ? <p><strong>{he ? "דרישות תזונתיות:" : "Dietary:"}</strong> {selected.summary.dietaryRequirements.join(", ")}</p> : null}{selected?.summary.preferences.length ? <p><strong>{he ? "העדפות:" : "Preferences:"}</strong> {selected.summary.preferences.join(", ")}</p> : null}{selected?.summary.specialRequests.length ? <p><strong>{he ? "בקשות מיוחדות:" : "Special requests:"}</strong> {selected.summary.specialRequests.join(", ")}</p> : null}</div>
        <OrderSummary order={selectedOrder} he={he} />
      </aside>
    </div>
  </section>;
}

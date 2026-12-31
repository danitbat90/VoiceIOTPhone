import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@voice-iot-waiter/i18n";
import type { GuestChatMessage, GuestNotice, GuestServiceKind } from "./entryFlow";
import { noticeText } from "./guestNotice";

const copy = {
  he: ["המארחת הדיגיטלית שלך · מוכנה להזמנה", "ההזמנה שלך (טרם נשלחה)", "עריכה", "שליחה"],
  en: ["Your digital host · Ready to order", "Your order (not sent yet)", "Edit", "Send"],
  ru: ["Ваш цифровой помощник · Можно заказывать", "Ваш заказ (ещё не отправлен)", "Изменить", "Отправить"],
  ar: ["مضيفتك الرقمية · جاهزة للطلب", "طلبك (لم يُرسل بعد)", "تعديل", "إرسال"],
  es: ["Tu anfitriona digital · Lista para pedir", "Tu pedido (aún no enviado)", "Editar", "Enviar"],
  fr: ["Votre hôtesse numérique · Prête à prendre votre commande", "Votre commande (pas encore envoyée)", "Modifier", "Envoyer"],
} as const;

const privacyCopy = {
  he: ["הצ׳אט פרטי. אודיו גולמי לא נשמר.", "המסעדה אינה שומרת תמלילים.", "המסעדה שומרת תמלילים למשך {days} ימים."],
  en: ["This chat is private. Raw microphone audio is not stored.", "The restaurant does not store transcripts.", "The restaurant stores transcripts for {days} days."],
  ru: ["Это личный чат. Запись с микрофона не хранится.", "Ресторан не хранит расшифровки.", "Ресторан хранит расшифровки. Срок хранения в днях — {days}."],
  ar: ["هذه الدردشة خاصة. لا يُحفظ صوت الميكروفون الخام.", "لا يحتفظ المطعم بالنصوص.", "يحتفظ المطعم بالنصوص. مدة الاحتفاظ بالأيام هي {days}."],
  es: ["Este chat es privado. El audio del micrófono no se guarda.", "El restaurante no guarda transcripciones.", "El restaurante guarda las transcripciones durante {days} días."],
  fr: ["Cette discussion est privée. L’audio brut du micro n’est pas conservé.", "Le restaurant ne conserve pas les transcriptions.", "Le restaurant conserve les transcriptions pendant {days} jours."],
} as const;

const controls = {
  he: ["השתקת גאיה", "הפעלת קול", "לחיצה ממושכת לדיבור", "בקשות שירות", "ההזמנה נשלחה"],
  en: ["Mute GAIA", "Turn sound on", "Hold to talk", "Service requests", "Order sent"],
  ru: ["Выключить звук", "Включить звук", "Удерживайте для разговора", "Запросы персоналу", "Заказ отправлен"],
  ar: ["كتم صوت غايا", "تشغيل الصوت", "اضغط مطولاً للتحدث", "طلبات الخدمة", "أُرسل الطلب"],
  es: ["Silenciar a GAIA", "Activar sonido", "Mantén pulsado para hablar", "Solicitudes de servicio", "Pedido enviado"],
  fr: ["Couper le son", "Activer le son", "Maintenez pour parler", "Demandes de service", "Commande envoyée"],
} as const;

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="9" y="2.75" width="6" height="11" rx="3" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M6.5 11.25a5.5 5.5 0 0 0 11 0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M12 16.75v3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20.5 3.5 10.2 13.8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20.5 3.5 13.6 20.2l-3.4-6.4-6.4-3.4 16.7-6.9Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ServiceIcon({ kind }: { kind: GuestServiceKind }) {
  if (kind === "WATER") return <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M12 3s6 6.2 6 10.2A6 6 0 0 1 6 13.2C6 9.2 12 3 12 3Z" /></svg>;
  if (kind === "NAPKINS") return <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.7" d="M7 5h10v14H7zM9 8h6M9 12h6" /></svg>;
  return <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.7" /><path fill="none" stroke="currentColor" strokeWidth="1.7" d="M6 19c1.2-3 3.2-4.5 6-4.5S16.8 16 18 19" /></svg>;
}

function heldLabel(item: {
  name: string;
  approvalPending: boolean;
  courseCancelled?: boolean;
  approvalReminderDue?: boolean;
  approvalRejected?: boolean;
  approvedAndSent?: boolean;
  rejectedReason?: string | null;
  alternativeName?: string | null;
}, locale: keyof typeof copy, labels: { approvalRejectedReason: (reason: string) => string; approvalRejectedAskStaff: string; approvalRejectedAlternative: (name: string) => string }) {
  if (item.courseCancelled) {
    const cancelled = {
      he: "בוטל כי המנה המקושרת בוטלה", en: "cancelled because the linked course was cancelled",
      ru: "отменён из-за отмены связанного блюда", ar: "أُلغي بسبب إلغاء الطبق المرتبط به",
      es: "cancelado porque se canceló el plato asociado", fr: "annulé car le plat associé a été annulé",
    };
    return `${item.name} · ${cancelled[locale]}`;
  }
  const status = item.approvedAndSent
    ? { he: "אושר ונשלח להכנה", en: "approved and sent", ru: "подтверждено", ar: "تمت الموافقة", es: "aprobado", fr: "validé" }
    : item.approvalRejected
      ? { he: "נדחה על ידי מנהל המשמרת", en: "declined by the manager", ru: "отклонено менеджером", ar: "رفضه المدير", es: "rechazado por el gerente", fr: "refusé par le responsable" }
      : item.approvalPending
        ? { he: "ממתינה לאישור מנהל המשמרת", en: "waiting for manager approval", ru: "ожидает подтверждения", ar: "بانتظار موافقة المدير", es: "pendiente de aprobación", fr: "en attente de validation" }
        : { he: "ממתינה לתזמון", en: "waiting for timing", ru: "ожидает подачи", ar: "بانتظار موعد التقديم", es: "en espera del momento", fr: "en attente du moment" };
  const reason = String(item.rejectedReason ?? "").trim();
  const parts = [`${item.name} ${status[locale]}`];
  if (item.approvalPending && item.approvalReminderDue && !item.approvalRejected && !item.approvedAndSent) {
    parts.push(({ he: "אנחנו עדיין ממתינים לאישור המנהל.", en: "We are still waiting for the manager's approval.", ru: "Мы всё ещё ждём подтверждения менеджера.", ar: "ما زلنا ننتظر موافقة المدير.", es: "Seguimos esperando la aprobación del responsable.", fr: "Nous attendons toujours la validation du responsable." })[locale]);
  }
  if (item.approvalRejected) {
    if (reason) parts.push(labels.approvalRejectedReason(reason));
    parts.push(item.alternativeName ? labels.approvalRejectedAlternative(item.alternativeName) : labels.approvalRejectedAskStaff);
  }
  return parts.join(" · ");
}

export function GuestChatMute({ muted, onToggle }: { muted: boolean; onToggle: () => void }) {
  const { locale } = useI18n();
  const [mute, unmute] = controls[locale];
  return <button type="button" className="guest-chat-mute" aria-label={muted ? unmute : mute}
    title={muted ? unmute : mute} aria-pressed={muted} onClick={onToggle}>
    <span aria-hidden="true">{muted ? "🔇" : "🔊"}</span>
  </button>;
}

export function GuestChatScreen({ transcriptPrivacy, displayName, messages, draft, busy, notice, orderLines, onReview, onDraft, onSend, onQuickReply, held, sent, onHold, onRelease, enabledButtons, onOpenService, requestService, heldItems, onConfirm, drinkTimingControls, cashReview, complaintReview, confirming, orderError }: {
  transcriptPrivacy?: { storeTranscripts: boolean; transcriptRetentionDays: number };
  displayName?: string;
  messages: GuestChatMessage[];
  draft: string;
  busy: boolean;
  notice: GuestNotice | null;
  orderLines: { id: string; name: string; quantity: number; imageUrl?: string; priceLabel?: string | null; note?: string }[];
  onReview: () => void;
  onDraft: (value: string) => void;
  onSend: () => void;
  onQuickReply?: (reply: string) => void;
  held: boolean;
  sent: boolean;
  onHold?: () => void;
  onRelease: () => void;
  enabledButtons?: Partial<Record<GuestServiceKind, boolean>>;
  onOpenService?: () => void;
  requestService?: (kind: GuestServiceKind) => Promise<void>;
  heldItems: { courseCancelled?: boolean; reminderOrdinal?: number; name: string; approvalPending: boolean; approvalReminderDue?: boolean; approvalRejected?: boolean; approvedAndSent?: boolean; rejectedReason?: string | null; alternativeName?: string | null }[];
  onConfirm?: () => void;
  drinkTimingControls?: ReactNode;
  cashReview?: ReactNode;
  complaintReview?: ReactNode;
  confirming: boolean;
  orderError: string | null;
}) {
  const { locale, t } = useI18n();
  const [privateChat, unsentOrder, editOrder, send] = copy[locale];
  const [privacy, disabled, enabled] = privacyCopy[locale];
  const retention = transcriptPrivacy?.storeTranscripts === false
    ? disabled : enabled.replace("{days}", String(transcriptPrivacy?.transcriptRetentionDays ?? 30));
  const placeholder = onHold ? t.guest.chatPlaceholderVoice : t.guest.chatPlaceholder;
  const confirm = { he: "אישור ושליחה", en: "Confirm and send", ru: "Подтвердить и отправить", ar: "تأكيد وإرسال", es: "Confirmar y enviar", fr: "Confirmer et envoyer" }[locale];
  const [, , hold, service, orderSent] = controls[locale];
  const serviceCopy = {
    he: ["מים", "מפיות", "איש צוות", "עוד", "הבקשה נשלחה לצוות", "שליחת הבקשה נכשלה"],
    en: ["Water", "Napkins", "Staff", "More", "Request sent to staff", "Could not send your request"],
    ru: ["Вода", "Салфетки", "Персонал", "Ещё", "Запрос отправлен", "Не удалось отправить запрос"],
    ar: ["ماء", "مناديل", "الطاقم", "المزيد", "أُرسل الطلب إلى الطاقم", "تعذّر إرسال الطلب"],
    es: ["Agua", "Servilletas", "Personal", "Más", "Solicitud enviada", "No se pudo enviar la solicitud"],
    fr: ["Eau", "Serviettes", "Équipe", "Plus", "Demande envoyée", "Impossible d’envoyer la demande"],
  }[locale];
  const [serviceState, setServiceState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  async function request(kind: GuestServiceKind) {
    if (!requestService || serviceState === "sending" || enabledButtons?.[kind] === false) return;
    setServiceState("sending");
    try {
      await requestService(kind);
      setServiceState("sent");
    } catch {
      setServiceState("error");
    }
  }
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, busy, notice]);

  const lastMessage = messages.at(-1);
  const yesNo = { he: ["כן", "לא"], en: ["Yes", "No"], ru: ["Да", "Нет"], ar: ["نعم", "لا"], es: ["Sí", "No"], fr: ["Oui", "Non"] }[locale];
  const prompt = lastMessage?.text ?? "";
  const confirmation = lastMessage?.addConfirmation
    || /(?:say yes or add it|תגידו כן או כתבו תוסיף)\.?\s*$/iu.test(prompt)
    || /(?:would you like a recommendation|shall i add .+|should i add .+|האם להוסיף .+)[?؟]\s*$/iu.test(prompt);
  const quickReplies = lastMessage?.quickReplies?.length ? lastMessage.quickReplies : confirmation ? yesNo : [];
  const showQuickReplies = onQuickReply && !busy && !draft.trim() && !complaintReview && !cashReview && !drinkTimingControls
    && lastMessage?.role === "ASSISTANT" && quickReplies.length > 0 && !lastMessage.assistantUnavailable
    && !lastMessage.menuInformationUnavailable && !lastMessage.orderingUnavailable;
  const showDock = Boolean(
    orderLines.length > 0 || heldItems.length || orderError || sent,
  );

  return (
    <section className="guest-assistant guest-chat-screen" id="guest-chat" aria-label={displayName ? `${privateChat} · ${displayName}` : privateChat}>
      <header className="guest-chat-identity">
        <span className="guest-chat-avatar" aria-hidden="true">G</span>
        <div>
          <strong>{t.brand} <span className="guest-chat-ai">AI</span></strong>
          <p>{privateChat}</p>
          <p className="guest-note">{privacy} {retention}</p>
        </div>
      </header>

      <div className="guest-chat-body" ref={logRef}>
        <div className="guest-log" role="log" aria-live="polite">
          {messages.map((message, index) => (
            <article key={`${message.role}-${index}`} className={message.role === "GUEST" ? "guest-bubble is-guest" : "guest-bubble is-assistant"}>
              {message.role === "GUEST" ? null : <span className="guest-bubble-dot" aria-hidden="true" />}
              <div>
                <p dir="auto">{message.text}</p>
                {message.menuInformationUnavailable ? <p className="guest-note">{t.guest.menuUnknown}</p> : null}
                {message.orderingUnavailable ? <p className="guest-note">{t.guest.orderingLater}</p> : null}
                {message.assistantUnavailable ? <p className="guest-note">{t.guest.assistantUnavailable}</p> : null}
              </div>
            </article>
          ))}
          {showQuickReplies && <div className="guest-chat-actions">
            {quickReplies.map(reply => <button key={reply} type="button" onClick={() => onQuickReply(reply)}>{reply}</button>)}
          </div>}
          {cashReview}
          {complaintReview}
          {busy ? <p className="guest-status" role="status">{t.guest.thinking}</p> : null}
          {notice ? <p className="guest-error-inline" role="alert">{noticeText(notice, t)}
            {draft.trim() ? <button type="button" disabled={busy} onClick={onSend}>{t.guest.retry}</button> : null}
          </p> : null}
          {heldItems.filter((item) => !item.courseCancelled && item.approvalPending && item.approvalReminderDue && !item.approvalRejected).map((item, index) => (
            <p key={`notice-${index}-${item.reminderOrdinal ?? 1}`} className="guest-chat-notice" role="status">{heldLabel(item, locale, t.guest.tableView)}</p>
          ))}
        </div>
      </div>

      {showDock ? (
        <div className="guest-chat-dock">
          {orderLines.length > 0 ? (
            <section className="guest-chat-order" data-status="unsent" aria-label={unsentOrder}>
              <div className="guest-chat-order-head">
                <strong>{unsentOrder}</strong>
                <button type="button" onClick={onReview}>
                  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                    <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M4 20h4L18.5 9.5l-4-4L4 16v4Z" />
                    <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" d="m13.5 6.5 4 4" />
                  </svg>
                  {editOrder}
                </button>
              </div>
              <ul>{orderLines.map((line) => (
                <li key={line.id}>
                  {line.imageUrl ? <img src={line.imageUrl} alt="" loading="lazy" /> : <span className="guest-chat-thumb" aria-hidden="true" />}
                  <span className="guest-chat-line">
                    <bdi>{line.quantity} × {line.name}</bdi>
                    {line.note ? <small>{line.note}</small> : null}
                  </span>
                  {line.priceLabel ? <bdi className="guest-chat-price">{line.priceLabel}</bdi> : null}
                </li>
              ))}</ul>
              {drinkTimingControls ? <div className="guest-chat-order-timing">{drinkTimingControls}</div> : null}
              {onConfirm ? <button type="button" className="guest-chat-confirm" disabled={confirming || busy} onClick={onConfirm}>{confirm}</button> : null}
            </section>
          ) : null}

          {heldItems.filter((item) => item.courseCancelled || !(item.approvalPending && item.approvalReminderDue)).map((item, index) => <p key={index} className="guest-chat-held" data-status={item.courseCancelled ? "cancelled" : item.approvalRejected ? "rejected" : item.approvedAndSent ? "sent" : "waiting"} role="status">{heldLabel(item, locale, t.guest.tableView)}</p>)}
          {orderError ? <p className="guest-error-inline" role="alert">{orderError}</p> : null}
          {sent && !orderLines.length && !heldItems.length ? <p className="guest-status" data-status="sent" role="status">{orderSent}</p> : null}
        </div>
      ) : null}

      <div className="guest-chat-composer">
        {serviceState === "sent" || serviceState === "error" ? (
          <p className="guest-chat-service-note" role={serviceState === "error" ? "alert" : "status"}>{serviceCopy[serviceState === "sent" ? 4 : 5]}</p>
        ) : null}
        {requestService || onOpenService ? (
          <div className="guest-chat-actions" role="group" aria-label={service}>
            {requestService ? (["WATER", "NAPKINS", "STAFF"] as const).map((kind, index) => enabledButtons?.[kind] === false ? null : (
              <button type="button" key={kind} disabled={serviceState === "sending"} onClick={() => void request(kind)}>
                <ServiceIcon kind={kind} />{serviceCopy[index]}
              </button>
            )) : null}
            {onOpenService ? <button type="button" onClick={onOpenService} title={service}>{serviceCopy[3]}</button> : null}
          </div>
        ) : null}
        <form onSubmit={(event) => { event.preventDefault(); if (!busy && draft.trim()) onSend(); }}>
          <div className="guest-chat-field">
            <label className="guest-sr" htmlFor="guest-question">{placeholder}</label>
            <textarea id="guest-question" value={draft} dir="auto" placeholder={placeholder} rows={1}
              onChange={(event) => onDraft(event.target.value)} />
            <button type="submit" className="guest-chat-send" aria-label={send} disabled={busy || !draft.trim()}>
              <SendIcon />
            </button>
          </div>
          {onHold ? <button type="button" className="guest-chat-mic" aria-label={hold} title={hold} aria-pressed={held}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              event.currentTarget.setPointerCapture?.(event.pointerId);
              onHold();
            }}
            onPointerUp={onRelease} onPointerCancel={onRelease} onLostPointerCapture={onRelease} onBlur={onRelease}
            onKeyDown={(event) => {
              if (event.key !== " " && event.key !== "Enter") return;
              event.preventDefault();
              if (!event.repeat) onHold();
            }}
            onKeyUp={(event) => {
              if (event.key !== " " && event.key !== "Enter") return;
              event.preventDefault();
              onRelease();
            }}><MicIcon /></button> : null}
        </form>
      </div>
    </section>
  );
}

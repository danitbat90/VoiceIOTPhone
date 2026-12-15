import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@voice-iot-waiter/i18n";
import type { GuestChatMessage, GuestNotice, GuestServiceKind } from "./entryFlow";
import { noticeText } from "./guestNotice";

const copy = {
  he: ["המלצנית הדיגיטלית שלך · מוכנה להזמנה", "ההזמנה שלך (טרם נשלחה)", "עריכה", "כתבו הודעה או החזיקו לדיבור...", "שליחה", "גאיה"],
  en: ["Your digital host · Ready to order", "Your order (not sent yet)", "Edit", "Write a message or hold to talk...", "Send", "Gaia"],
  ru: ["Ваш цифровой хостес · Готова принять заказ", "Ваш заказ (ещё не отправлен)", "Изменить", "Напишите или удерживайте для речи...", "Отправить", "Gaia"],
  ar: ["مضيفتك الرقمية · جاهزة للطلب", "طلبك (لم يُرسل بعد)", "تعديل", "اكتب رسالة أو اضغط مطولاً للتحدث...", "إرسال", "غايا"],
  es: ["Tu anfitriona digital · Lista para pedir", "Tu pedido (aún no enviado)", "Editar", "Escribe o mantén pulsado para hablar...", "Enviar", "Gaia"],
  fr: ["Votre hôtesse digitale · Prête à commander", "Votre commande (pas encore envoyée)", "Modifier", "Écrivez ou maintenez pour parler...", "Envoyer", "Gaia"],
} as const;

const controls = {
  he: ["השתקת גאיה", "הפעלת קול", "לחיצה ממושכת לדיבור", "בקשות שירות", "ההזמנה נשלחה"],
  en: ["Mute Gaia", "Turn sound on", "Hold to talk", "Service requests", "Order sent"],
  ru: ["Выключить звук", "Включить звук", "Удерживайте для разговора", "Запросы персоналу", "Заказ отправлен"],
  ar: ["كتم صوت غايا", "تشغيل الصوت", "اضغط مطولاً للتحدث", "طلبات الخدمة", "أُرسل الطلب"],
  es: ["Silenciar a Gaia", "Activar sonido", "Mantén pulsado para hablar", "Solicitudes de servicio", "Pedido enviado"],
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

function heldLabel(item: { name: string; approvalPending: boolean; approvalRejected?: boolean; approvedAndSent?: boolean }, locale: keyof typeof copy) {
  const status = item.approvedAndSent
    ? { he: "אושר ונשלח להכנה", en: "approved and sent", ru: "подтверждено", ar: "تمت الموافقة", es: "aprobado", fr: "validé" }
    : item.approvalRejected
      ? { he: "נדחה על ידי מנהל המשמרת", en: "declined by the manager", ru: "отклонено менеджером", ar: "رفضه المدير", es: "rechazado por el gerente", fr: "refusé par le responsable" }
      : item.approvalPending
        ? { he: "ממתינה לאישור מנהל המשמרת", en: "waiting for manager approval", ru: "ожидает подтверждения", ar: "بانتظار موافقة المدير", es: "pendiente de aprobación", fr: "en attente de validation" }
        : { he: "ממתינה לתזמון", en: "waiting for timing", ru: "ожидает подачи", ar: "بانتظار موعد التقديم", es: "en espera del momento", fr: "en attente du moment" };
  return `${item.name} ${status[locale]}`;
}

export function GuestChatMute({ muted, onToggle }: { muted: boolean; onToggle: () => void }) {
  const { locale } = useI18n();
  const [mute, unmute] = controls[locale];
  return <button type="button" className="guest-chat-mute" aria-label={muted ? unmute : mute}
    title={muted ? unmute : mute} aria-pressed={muted} onClick={onToggle}>
    <span aria-hidden="true">{muted ? "🔇" : "🔊"}</span>
  </button>;
}

export function GuestChatScreen({ displayName, messages, draft, busy, notice, orderLines, onReview, onDraft, onSend, held, sent, onHold, onRelease, onService, onOpenService, requestService, heldItems, onStartMains, onConfirm, drinkTimingControls, confirming, orderError }: {
  displayName?: string;
  messages: GuestChatMessage[];
  draft: string;
  busy: boolean;
  notice: GuestNotice | null;
  orderLines: { id: string; name: string; quantity: number; imageUrl?: string; priceLabel?: string | null; note?: string }[];
  onReview: () => void;
  onDraft: (value: string) => void;
  onSend: () => void;
  held: boolean;
  sent: boolean;
  onHold?: () => void;
  onRelease: () => void;
  onService?: () => void;
  onOpenService?: () => void;
  requestService?: (kind: GuestServiceKind) => Promise<void>;
  heldItems: { name: string; approvalPending: boolean; approvalRejected?: boolean; approvedAndSent?: boolean }[];
  onStartMains?: () => Promise<void>;
  onConfirm?: () => void;
  drinkTimingControls?: ReactNode;
  confirming: boolean;
  orderError: string | null;
}) {
  const { locale, t } = useI18n();
  const [privateChat, unsentOrder, editOrder, placeholder, send, gaia] = copy[locale];
  const confirm = { he: "אישור ושליחה", en: "Confirm and send", ru: "Подтвердить и отправить", ar: "تأكيد وإرسال", es: "Confirmar y enviar", fr: "Confirmer et envoyer" }[locale];
  const [, , hold, service, orderSent] = controls[locale];
  const startMains = {
    he: ["להתחיל להכין את העיקריות?", "כן, להתחיל"],
    en: ["Start preparing the mains?", "Yes, start"],
    ru: ["Начать готовить основные блюда?", "Да, начать"],
    ar: ["نبدأ بتحضير الأطباق الرئيسية؟", "نعم، ابدأ"],
    es: ["¿Empezamos los platos principales?", "Sí, empezar"],
    fr: ["Lancer les plats principaux ?", "Oui, lancer"],
  }[locale];
  const serviceCopy = {
    he: ["מים", "מפיות", "איש צוות", "עוד בקשות", "הבקשה נשלחה לצוות", "שליחת הבקשה נכשלה"],
    en: ["Water", "Napkins", "Staff", "More requests", "Request sent to staff", "Could not send your request"],
    ru: ["Вода", "Салфетки", "Персонал", "Ещё", "Запрос отправлен", "Не удалось отправить запрос"],
    ar: ["ماء", "مناديل", "الطاقم", "المزيد", "أُرسل الطلب إلى الطاقم", "تعذّر إرسال الطلب"],
    es: ["Agua", "Servilletas", "Personal", "Más solicitudes", "Solicitud enviada", "No se pudo enviar la solicitud"],
    fr: ["Eau", "Serviettes", "Équipe", "Autres demandes", "Demande envoyée", "Impossible d’envoyer la demande"],
  }[locale];
  const [serviceState, setServiceState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  async function request(kind: GuestServiceKind) {
    if (!requestService) return;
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

  const pendingHold = heldItems.find((item) => !item.approvedAndSent);
  const holdBanner = pendingHold ? heldLabel(pendingHold, locale) : null;
  const showDock = Boolean(
    orderLines.length > 0 || onStartMains || holdBanner || orderError || (sent && orderLines.length === 0),
  );

  return (
    <section className="guest-assistant guest-chat-screen" id="guest-chat" aria-label={displayName ? `${privateChat} · ${displayName}` : privateChat}>
      <header className="guest-chat-identity">
        <span className="guest-chat-avatar" aria-hidden="true">G</span>
        <div>
          <strong>{gaia} <span className="guest-chat-ai">AI</span></strong>
          <p>{privateChat}</p>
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
          {busy ? <p className="guest-status" role="status">{t.guest.thinking}</p> : null}
          {notice ? <p className="guest-error-inline" role="alert">{noticeText(notice, t)}</p> : null}
        </div>
      </div>

      {showDock ? (
        <div className="guest-chat-dock">
          {orderLines.length > 0 ? (
            <section className="guest-chat-order" aria-label={unsentOrder}>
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
              {onConfirm ? drinkTimingControls : null}
              {onConfirm ? <button type="button" className="guest-chat-confirm" disabled={confirming || busy} onClick={onConfirm}>{confirm}</button> : null}
            </section>
          ) : null}

          {onStartMains ? (
            <div className="guest-chat-held guest-chat-held-action">
              <span>{startMains[0]}</span>
              <button type="button" disabled={confirming} onClick={() => void onStartMains()}>{startMains[1]}</button>
            </div>
          ) : null}

          {holdBanner ? <p className="guest-chat-held" role="status">{holdBanner}</p> : null}
          {orderError ? <p className="guest-error-inline" role="alert">{orderError}</p> : null}
          {sent && !orderLines.length ? <p className="guest-status" role="status">{orderSent}</p> : null}
        </div>
      ) : null}

      <div className="guest-chat-composer">
        {serviceState === "sent" || serviceState === "error" ? (
          <p className="guest-chat-service-note" role={serviceState === "error" ? "alert" : "status"}>{serviceCopy[serviceState === "sent" ? 4 : 5]}</p>
        ) : null}
        {onOpenService ? (
          <div className="guest-chat-actions" aria-label={service}>
            <button type="button" onClick={onOpenService}>{service}</button>
          </div>
        ) : requestService || onService ? (
          <div className="guest-chat-actions" aria-label={service}>
            {requestService ? (["WATER", "NAPKINS", "STAFF"] as const).map((kind, index) => (
              <button type="button" key={kind} disabled={serviceState === "sending"} onClick={() => void request(kind)}>
                <ServiceIcon kind={kind} />{serviceCopy[index]}
              </button>
            )) : null}
            {onService ? <button type="button" onClick={onService}><span aria-hidden="true">+</span> {serviceCopy[3]}</button> : null}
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

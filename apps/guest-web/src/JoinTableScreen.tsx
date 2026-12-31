import { LanguageSwitcher, LOCALES, ThemeToggle, isLocale, useI18n, useTheme, type Locale } from "@voice-iot-waiter/i18n";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { classifyGuestError, type GuestEntryServices, type GuestJoinResult, type GuestNotice, type GuestTablePreview } from "./entryFlow";
import { noticeText } from "./guestNotice";

const labels = {
  en: {
    welcome: "Welcome",
    intro: "Join your table and order from your phone.",
    name: "Your name",
    language: "Language (6 supported)",
    already: "Already at the table",
    empty: "Be the first to join",
    join: "Join the table",
    voice: "GAIA speaks by default. You can mute it at any time.",
    privacy: "This chat is private to you. Raw microphone audio is not stored. Transcripts are kept only when the restaurant enables retention, and then only for its retention window.",
    powered: "Powered by",
    closed: "The table is not open yet",
    askStaff: "Please ask a host or staff member to open the table.",
    whyClosed: "Staff open the table to prevent remote orders.",
    full: "This table is full. Ask a staff member for help.",
    retry: "Check again",
    loading: "Connecting…",
    joining: "Joining…",
    table: "Table",
    invalid: "This table link is not valid.",
    revoked: "This table link is no longer active.",
    disabled: "This table link has been turned off.",
    network: "We could not reach the restaurant. Try again.",
  },
  he: {
    welcome: "ברוכים הבאים",
    intro: "הצטרפו לשולחן והזמינו ישירות מהטלפון",
    name: "השם שלך",
    language: "שפה (6 שפות נתמכות)",
    already: "כבר בשולחן",
    empty: "עדיין אין מצטרפים",
    join: "הצטרפות לשולחן",
    voice: "גאיה מדברת בקול. ניתן להשתיק בכל רגע.",
    privacy: "הצ'אט פרטי לכם. אודיו גולמי מהמיקרופון לא נשמר. תמלילים נשמרים רק אם המסעדה מפעילה שמירה, ורק למשך חלון השמירה שלה.",
    powered: "מופעל על ידי",
    closed: "השולחן עדיין לא נפתח",
    askStaff: "נא לפנות למארחת או לאיש צוות כדי לפתוח את השולחן.",
    whyClosed: "פתיחת שולחן דרך הצוות מונעת הזמנות מרחוק.",
    full: "השולחן מלא. פנו לצוות לעזרה.",
    retry: "בדיקה מחדש",
    loading: "מתחברים…",
    joining: "מצטרפים…",
    table: "שולחן",
    invalid: "הקישור לשולחן אינו תקין.",
    revoked: "הקישור לשולחן אינו פעיל עוד.",
    disabled: "הקישור לשולחן הושבת.",
    network: "לא הצלחנו להתחבר למסעדה. אפשר לנסות שוב.",
  },
  ru: {
    welcome: "Добро пожаловать",
    intro: "Присоединитесь к столу и закажите с телефона.",
    name: "Ваше имя",
    language: "Язык (6 языков)",
    already: "Уже за столом",
    empty: "Пока никто не присоединился",
    join: "Присоединиться к столу",
    voice: "Гайя отвечает голосом. Звук можно отключить.",
    privacy: "Этот чат виден только вам. Сырой звук микрофона не сохраняется. Расшифровки хранятся только если ресторан включил хранение, и только в пределах его срока.",
    powered: "Работает на",
    closed: "Стол ещё не открыт",
    askStaff: "Попросите сотрудника открыть стол.",
    whyClosed: "Стол открывает сотрудник, чтобы предотвратить удалённые заказы.",
    full: "За этим столом нет свободных мест. Обратитесь к персоналу.",
    retry: "Проверить снова",
    loading: "Подключение…",
    joining: "Присоединение…",
    table: "Стол",
    invalid: "Недействительная ссылка на стол.",
    revoked: "Ссылка больше не активна.",
    disabled: "Ссылка отключена.",
    network: "Не удалось подключиться. Попробуйте снова.",
  },
  ar: {
    welcome: "أهلًا وسهلًا",
    intro: "انضم إلى الطاولة واطلب مباشرة من هاتفك.",
    name: "اسمك",
    language: "اللغة (٦ لغات متاحة)",
    already: "الموجودون على الطاولة",
    empty: "لم ينضم أحد بعد",
    join: "الانضمام إلى الطاولة",
    voice: "تتحدث غايا بصوت مسموع. يمكنك كتم الصوت في أي وقت.",
    privacy: "هذه الدردشة خاصة بك. لا يُحفظ صوت الميكروفون الخام. تُحفظ النصوص فقط إذا فعّل المطعم الاحتفاظ، ولمدة الاحتفاظ لديه فقط.",
    powered: "بدعم من",
    closed: "الطاولة ليست مفتوحة بعد",
    askStaff: "يرجى الطلب من أحد أفراد الطاقم فتح الطاولة.",
    whyClosed: "يفتح الطاقم الطاولة لمنع الطلبات عن بُعد.",
    full: "الطاولة ممتلئة. اطلبوا المساعدة من الطاقم.",
    retry: "إعادة التحقق",
    loading: "جارٍ الاتصال…",
    joining: "جارٍ الانضمام…",
    table: "الطاولة",
    invalid: "رابط الطاولة غير صالح.",
    revoked: "رابط الطاولة لم يعد فعالًا.",
    disabled: "رابط الطاولة معطّل.",
    network: "تعذر الاتصال. حاول مرة أخرى.",
  },
  es: {
    welcome: "Te damos la bienvenida",
    intro: "Únete a tu mesa y haz tu pedido desde el móvil.",
    name: "Tu nombre",
    language: "Idioma (6 disponibles)",
    already: "Ya en la mesa",
    empty: "Todavía no se ha unido nadie",
    join: "Unirme a la mesa",
    voice: "GAIA habla por defecto. Puedes silenciarla en cualquier momento.",
    privacy: "Este chat es privado. El audio del micrófono no se guarda. Las transcripciones se conservan solo si el restaurante activa la retención, y solo durante su plazo.",
    powered: "Con tecnología de",
    closed: "La mesa aún no está abierta",
    askStaff: "Pide al personal que abra la mesa.",
    whyClosed: "El personal abre la mesa para evitar pedidos a distancia.",
    full: "Esta mesa está llena. Pide ayuda al personal.",
    retry: "Comprobar de nuevo",
    loading: "Conectando…",
    joining: "Uniéndote…",
    table: "Mesa",
    invalid: "El enlace de la mesa no es válido.",
    revoked: "El enlace ya no está activo.",
    disabled: "El enlace de la mesa está desactivado.",
    network: "No pudimos conectar. Inténtalo de nuevo.",
  },
  fr: {
    welcome: "Bienvenue",
    intro: "Rejoignez votre table et commandez depuis votre téléphone.",
    name: "Votre prénom",
    language: "Langue (6 disponibles)",
    already: "Déjà à table",
    empty: "Personne n’a encore rejoint la table",
    join: "Rejoindre la table",
    voice: "GAIA parle par défaut. Vous pouvez couper le son à tout moment.",
    privacy: "Cette discussion est privée. L’audio brut du micro n’est pas conservé. Les transcriptions ne sont conservées que si le restaurant active la rétention, et seulement pendant sa durée.",
    powered: "Propulsé par",
    closed: "La table n’est pas encore ouverte",
    askStaff: "Demandez au personnel d’ouvrir la table.",
    whyClosed: "Le personnel ouvre la table pour éviter les commandes à distance.",
    full: "Cette table est complète. Demandez de l’aide au personnel.",
    retry: "Vérifier à nouveau",
    loading: "Connexion…",
    joining: "Connexion à la table…",
    table: "Table",
    invalid: "Le lien de la table n’est pas valide.",
    revoked: "Le lien n’est plus actif.",
    disabled: "Le lien de la table est désactivé.",
    network: "La connexion a échoué. Réessayez.",
  },
} satisfies Record<Locale, Record<string, string>>;

export function JoinTableScreen({ publicToken, services, onJoined }: {
  publicToken: string | null;
  services: GuestEntryServices;
  onJoined: (visit: GuestJoinResult) => void;
}) {
  const { t, locale, dir, setLocale } = useI18n();
  const { syncSavedPalette } = useTheme();
  const copy = labels[locale];
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<GuestTablePreview | null>(null);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<GuestNotice | null>(publicToken ? null : "invalid-token");
  const [joining, setJoining] = useState(false);
  const pending = useRef(false);
  const joinedRef = useRef(onJoined);
  useEffect(() => { joinedRef.current = onJoined; }, [onJoined]);

  useEffect(() => {
    if (!publicToken) return;
    let disposed = false;
    async function load(token: string) {
      try {
        await services.ensureAnonymous();
        if (disposed) return;
        const table = await services.preview(token);
        if (disposed) return;
        const resume = table.movedVisit ? services.resumeMovedVisit : services.resumeVisit;
        if (table.status === "OPEN" && (table.movedVisit || table.ownDisplayName) && resume) {
          const visit = await resume(token);
          if (!disposed) {
            if (visit.language && isLocale(visit.language)) setLocale(visit.language);
            joinedRef.current(visit);
          }
          return;
        }
        setName(current => current || table.ownDisplayName || "");
        setPreview(table);
      } catch (error) {
        if (!disposed) setNotice(classifyGuestError(error, "join"));
      }
    }
    void load(publicToken);
    return () => { disposed = true; };
  }, [publicToken, services, attempt, setLocale]);

  useEffect(() => {
    if (!publicToken || preview?.status !== "CLOSED") return;
    let disposed = false;
    let timer: number;
    const poll = async () => {
      try {
        const next = await services.preview(publicToken);
        if (disposed) return;
        if (next.status === "OPEN") {
          setNotice(null);
          setName(current => current || next.ownDisplayName || "");
          setPreview(next);
          return;
        }
      } catch {
        // Keep the closed screen visible until the next successful preview.
      }
      if (!disposed) timer = window.setTimeout(poll, 5000);
    };
    timer = window.setTimeout(poll, 5000);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [publicToken, preview?.status, services]);

  useEffect(() => {
    if (!preview?.themeId) return;
    syncSavedPalette(preview.themeId);
  }, [preview?.themeId, syncSavedPalette]);

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = name.trim();
    if (!publicToken || preview?.status !== "OPEN" || !displayName || displayName.length > 60 || pending.current) return;
    pending.current = true;
    setJoining(true);
    setNotice(null);
    try {
      services.preparePlayback?.();
      onJoined(await services.join(publicToken, displayName, locale));
    } catch (error) {
      const failure = classifyGuestError(error, "join");
      setNotice(failure);
      if (failure === "table-not-open") setPreview({ ...preview, status: "CLOSED", joinedGuests: [] });
      else if (failure !== "network" && failure !== "table-full") setPreview(null);
    } finally {
      pending.current = false;
      setJoining(false);
    }
  }

  function retry() {
    setNotice(null);
    setPreview(null);
    setAttempt((count) => count + 1);
  }

  const closed = preview?.status === "CLOSED" || notice === "table-not-open";
  const errorCopy = notice === "invalid-token" ? copy.invalid
    : notice === "revoked-token" ? copy.revoked
    : notice === "disabled-token" ? copy.disabled
    : notice === "table-full" ? copy.full
    : notice === "network" ? copy.network
    : notice ? noticeText(notice, t) : null;

  return (
    <main className="guest-join" dir={dir} data-guest-screen="join">
      <div className="guest-join-toolbar">
        <ThemeToggle />
      </div>
      <header className="guest-join-brand">
        {preview ? <p className="guest-join-table">{copy.table} <bdi>{preview.tableLabel}</bdi>{preview.branchName ? <> · <bdi>{preview.branchName}</bdi></> : null}</p> : null}
        <div className="guest-join-logo">
          {preview?.logoUrl ? <img src={preview.logoUrl} alt="" referrerPolicy="no-referrer" /> : (
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M5 19c2-4 4-6 8-9m-7 7C3 9 12 9 18 5c2 8-3 15-12 12Z" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </div>
        <p className="guest-join-restaurant">{preview?.restaurantName || "GAIA"}</p>
      </header>
      <section className="guest-join-card" aria-labelledby="guest-join-title">
        {closed ? (
          <>
            <span className="guest-join-lock" aria-hidden="true">🔒</span>
            <h1 id="guest-join-title" role="alert">{copy.closed}</h1>
            <p className="guest-join-intro">{copy.askStaff}</p>
            <p className="guest-join-already">{copy.whyClosed}</p>
            <button type="button" className="guest-join-primary" onClick={retry}>{copy.retry}</button>
          </>
        ) : (
          <>
            <h1 id="guest-join-title">{copy.welcome}</h1>
            {errorCopy ? <p role="alert">{errorCopy}</p> : null}
            {!preview && !notice ? <p role="status">{copy.loading}</p> : null}
            {!preview && notice && notice !== "invalid-token" && notice !== "revoked-token" ? (
              <button type="button" className="guest-join-primary" onClick={retry}>{copy.retry}</button>
            ) : null}
            {preview?.status === "OPEN" ? (
              <>
                <p className="guest-join-intro">{copy.intro}</p>
                <form onSubmit={(event) => void join(event)}>
                  <label htmlFor="guest-display-name">{copy.name} <span aria-hidden="true">*</span></label>
                  <input id="guest-display-name" name="displayName" type="text" autoComplete="given-name"
                    dir="auto" required maxLength={60} value={name} disabled={joining}
                    onChange={(event) => setName(event.target.value)} />
                  <fieldset className="guest-join-languages">
                    <legend>{copy.language}</legend>
                    <LanguageSwitcher locales={LOCALES} />
                  </fieldset>
                  <div className="guest-join-already">
                    {preview.joinedGuests.length > 0 ? (
                      <>
                        <div className="guest-join-avatars" aria-hidden="true">
                          {preview.joinedGuests.slice(0, 4).map((guest, index) => <span key={index}>{Array.from(guest)[0]}</span>)}
                        </div>
                        <span><strong>{copy.already}</strong>{" · "}{preview.joinedGuests.map((guest, index) => (
                          <span key={index}>{index ? ", " : ""}<bdi>{guest}</bdi></span>
                        ))}</span>
                      </>
                    ) : copy.empty}
                  </div>
                  <button type="submit" className="guest-join-primary" disabled={joining || !name.trim()}>
                    {joining ? copy.joining : copy.join} <span aria-hidden="true">{dir === "rtl" ? "←" : "→"}</span>
                  </button>
                  {preview.voiceEnabled === false ? null : <p className="guest-join-voice">{copy.voice}</p>}
                  <p className="guest-join-privacy">{copy.privacy}</p>
                </form>
              </>
            ) : null}
          </>
        )}
      </section>
      <footer className="guest-join-footer">{copy.powered} <strong>GAIA</strong></footer>
    </main>
  );
}

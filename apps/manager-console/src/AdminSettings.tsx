import { BranchServiceRouting } from "./BranchServiceRouting";
import { routeLabels } from "./serviceLabels";
import { updateRestaurantProfile, DEFAULT_STATION_TIMERS, normalizeTranscriptRetentionDays, type RestaurantProfile, type BranchProfile } from "@voice-iot-waiter/firebase-data";
import { httpsCallable } from "firebase/functions";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { getDb, getFirebaseFunctions } from "./firebase";
import { ImageUploadFields, imageValueFromForm } from "./ImageUploadFields";

const COPY = {
  en: {
    title: "Settings",
    name: "Restaurant name",
    logo: "Logo address",
    gaia: "Demo Card (test only)",
    cash: "Cash",
    payplus: "PayPlus card",
    voice: "Gaia voice",
    storeTranscripts: "Store guest chat and voice transcripts",
    storeTranscriptsHelp: "When off, chat and voice are processed to provide service, but transcripts are not kept after that turn. Raw microphone audio is not stored.",
    retentionDays: "Keep guest chat and voice transcripts for (days)",
    language: "Staff screen language",
    timers: "Station timers (orange / red minutes)",
    kitchen: "Kitchen",
    bar: "Bar",
    runners: "Runners",
    reminder: "Approval reminder (minutes)",
    reminderNote: "Unresolved approvals re-alert the manager after this interval.",
    shifts: "Shift hours",
    morning: "Morning",
    dinner: "Dinner",
    cutoff: "End of day",
    shiftNote: "Leave the shift hours empty until they are known. The report then stays on All day. Leave the cutoff empty to use midnight.",
    timezone: "Timezone",
    timezoneNote: "The report uses UTC until a timezone is saved.",
    info: "Restaurant info",
    wifi: "Wi-Fi",
    toilets: "Toilets",
    hours: "Opening hours",
    kosher: "Kosher",
    parking: "Parking",
    buttons: "Guest request buttons",
    save: "Save",
    saving: "Saving",
    saved: "Settings saved",
    failed: "Settings could not be saved.",
  },
  he: {
    title: "הגדרות",
    name: "שם המסעדה",
    logo: "כתובת הלוגו",
    gaia: "כרטיס הדגמה (לבדיקות בלבד)",
    cash: "מזומן",
    payplus: "אשראי PayPlus",
    voice: "קול של גאיה",
    storeTranscripts: "שמירת תמלילי צ'אט וקול",
    storeTranscriptsHelp: "כשהאפשרות כבויה, השיחה והקול מעובדים כדי לתת שירות, אבל התמליל לא נשמר אחרי הטיפול. אודיו גולמי אינו נשמר.",
    retentionDays: "שמירת תמלילי צ'אט וקול (ימים)",
    language: "שפת מסכי הצוות",
    timers: "שעוני תחנות (כתום / אדום, בדקות)",
    kitchen: "מטבח",
    bar: "בר",
    runners: "רצים",
    reminder: "תזכורת אישור (דקות)",
    reminderNote: "אישורים שלא נפתרו מתריעים שוב למנהל אחרי המרווח הזה.",
    shifts: "שעות משמרת",
    morning: "בוקר",
    dinner: "ערב",
    cutoff: "סוף היום",
    shiftNote: "השאירו את שעות המשמרת ריקות עד שהן ידועות. הדוח נשאר על כל היום. השאירו את סוף היום ריק כדי להשתמש בחצות.",
    timezone: "אזור זמן",
    timezoneNote: "הדוח משתמש ב-UTC עד שנשמר אזור זמן.",
    info: "מידע למסעדה",
    wifi: "Wi-Fi",
    toilets: "שירותים",
    hours: "שעות פתיחה",
    kosher: "כשרות",
    parking: "חניה",
    buttons: "כפתורי בקשה לאורח",
    save: "שמירה",
    saving: "שומר",
    saved: "ההגדרות נשמרו",
    failed: "לא ניתן לשמור את ההגדרות.",
  },
  ru: {
    title: "Настройки",
    name: "Название ресторана",
    logo: "Адрес логотипа",
    gaia: "Демо-карта (только для тестов)",
    cash: "Наличные",
    payplus: "Карта PayPlus",
    voice: "Голос Gaia",
    storeTranscripts: "Хранить расшифровки чата и голоса",
    storeTranscriptsHelp: "Если выключено, чат и голос обрабатываются для сервиса, но расшифровка не хранится после ответа. Сырой звук микрофона не сохраняется.",
    retentionDays: "Хранить расшифровки чата и голоса (дней)",
    language: "Язык экранов персонала",
    timers: "Таймеры станций (оранжевый / красный, минуты)",
    kitchen: "Кухня",
    bar: "Бар",
    runners: "Раннеры",
    reminder: "Напоминание об одобрении (минуты)",
    reminderNote: "Незакрытые подтверждения снова оповещают менеджера через этот интервал.",
    shifts: "Часы смены",
    morning: "Утро",
    dinner: "Ужин",
    cutoff: "Конец дня",
    shiftNote: "Оставьте часы смены пустыми, пока они неизвестны. Отчёт остаётся на весь день. Оставьте конец дня пустым, чтобы считать от полуночи.",
    timezone: "Часовой пояс",
    timezoneNote: "Отчёт использует UTC, пока часовой пояс не сохранён.",
    info: "Сведения о ресторане",
    wifi: "Wi-Fi",
    toilets: "Туалеты",
    hours: "Часы работы",
    kosher: "Кашрут",
    parking: "Парковка",
    buttons: "Кнопки просьб гостя",
    save: "Сохранить",
    saving: "Сохранение",
    saved: "Настройки сохранены",
    failed: "Не удалось сохранить настройки.",
  },
  ar: {
    title: "الإعدادات",
    name: "اسم المطعم",
    logo: "عنوان الشعار",
    gaia: "بطاقة تجريبية (للاختبار فقط)",
    cash: "نقداً",
    payplus: "بطاقة PayPlus",
    voice: "صوت غايا",
    storeTranscripts: "حفظ نصوص المحادثة والصوت",
    storeTranscriptsHelp: "عند الإيقاف تُعالَج المحادثة والصوت لتقديم الخدمة، لكن النص لا يُحفظ بعد هذا الدور. صوت الميكروفون الخام لا يُحفظ.",
    retentionDays: "مدة حفظ نصوص المحادثة والصوت (أيام)",
    language: "لغة شاشات الطاقم",
    timers: "مؤقتات المحطات (برتقالي / أحمر بالدقائق)",
    kitchen: "المطبخ",
    bar: "البار",
    runners: "طاقم الخدمة",
    reminder: "تذكير الموافقة (دقائق)",
    reminderNote: "الموافقات غير المحلولة تنبّه المدير مرة أخرى بعد هذه المدة.",
    shifts: "ساعات الوردية",
    morning: "صباح",
    dinner: "عشاء",
    cutoff: "نهاية اليوم",
    shiftNote: "اترك ساعات الوردية فارغة حتى تُعرف. يبقى التقرير على اليوم كله. اترك نهاية اليوم فارغة لاستخدام منتصف الليل.",
    timezone: "المنطقة الزمنية",
    timezoneNote: "يستخدم التقرير التوقيت العالمي حتى تُحفظ منطقة زمنية.",
    info: "معلومات المطعم",
    wifi: "Wi-Fi",
    toilets: "دورات المياه",
    hours: "ساعات العمل",
    kosher: "الكوشر",
    parking: "المواقف",
    buttons: "أزرار طلبات الضيف",
    save: "حفظ",
    saving: "جارٍ الحفظ",
    saved: "تم حفظ الإعدادات",
    failed: "تعذر حفظ الإعدادات.",
  },
} as const;

function copyFor(locale: string) {
  if (locale === "he") return COPY.he;
  if (locale === "ru") return COPY.ru;
  if (locale === "ar") return COPY.ar;
  return COPY.en;
}

const targets = { RUNNERS: ["ראנרים","Runners","الخدمة"], BAR: ["בר","Bar","البار"], KITCHEN: ["מטבח","Kitchen","المطبخ"], HOSTESS: ["מארחת","Hostess","الاستقبال"] };

export function AdminSettings({ restaurant, locale, dir, branches = [] }: { restaurant: RestaurantProfile; locale: string; dir: "rtl" | "ltr"; branches?: BranchProfile[] }) {
  const copy = copyFor(locale);
  const timers = restaurant.stationTimers ?? DEFAULT_STATION_TIMERS;
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const lost = () => setOffline(true);
    const restored = () => setOffline(false);
    window.addEventListener("offline", lost);
    window.addEventListener("online", restored);
    return () => {
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", restored);
    };
  }, []);
  const [demoCheckout, setDemoCheckout] = useState(false);
  const [payplusCheckout, setPayplusCheckout] = useState(false);

  useEffect(() => {
    let active = true;
    const callable = httpsCallable<{ restaurantId: string }, { demoCheckout: boolean; payplusCheckout?: boolean }>(getFirebaseFunctions(), "getPaymentCapabilities");
    void callable({ restaurantId: restaurant.id }).then(({ data }) => {
      if (active) {
        setDemoCheckout(data.demoCheckout === true);
        setPayplusCheckout(data.payplusCheckout === true);
      }
    }).catch(() => {
      if (active) {
        setDemoCheckout(false);
        setPayplusCheckout(false);
      }
    });
    return () => { active = false; };
  }, [restaurant.id]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (offline || !navigator.onLine || writing.current) return;
    const data = new FormData(event.currentTarget);
    const clock = (name: string) => String(data.get(name) ?? "");
    const hours = {
      morningStart: clock("morningStart"),
      morningEnd: clock("morningEnd"),
      dinnerStart: clock("dinnerStart"),
      dinnerEnd: clock("dinnerEnd"),
    };
    const shiftHours = Object.values(hours).every((value) => value === "") ? null : hours;
    const language = String(data.get("language") ?? "he");
    writing.current = true;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await updateRestaurantProfile(getDb(), restaurant.id, {
        name: String(data.get("name") ?? "").trim(),
        logoUrl: await imageValueFromForm(data, "logoUrl", restaurant.logoUrl),
        ...(demoCheckout ? { paymentProviderId: data.get("gaiaPayments") === "on" ? "demo" : "none" } : {}),
        cashPaymentsEnabled: data.get("cash") === "on",
        ...(payplusCheckout ? { payplusPaymentsEnabled: data.get("payplus") === "on" } : {}),
        voiceEnabled: data.get("voice") === "on",
        storeTranscripts: data.get("storeTranscripts") === "on",
        transcriptRetentionDays: normalizeTranscriptRetentionDays(Number(data.get("retention"))),
        defaultLanguage: language,
        stationDisplayLanguage: data.get("stationDisplayLanguage") === "en" ? "en" : data.get("stationDisplayLanguage") === "ar" ? "ar" : "he",
        supportedLanguages: Array.from(new Set([language, ...restaurant.supportedLanguages])),
        ...(String(data.get("timezone") ?? "").trim() ? { timezone: String(data.get("timezone") ?? "").trim() } : {}),
        approvalReminderMinutes: Number(data.get("reminder")),
        shiftHours: shiftHours ?? { morningStart: "", morningEnd: "", dinnerStart: "", dinnerEnd: "" },
        dayCutoff: String(data.get("dayCutoff") ?? ""),
        stationTimers: {
          kitchenOrange: Number(data.get("kitchenOrange")),
          kitchenRed: Number(data.get("kitchenRed")),
          barOrange: Number(data.get("barOrange")),
          barRed: Number(data.get("barRed")),
          runnersOrange: Number(data.get("runnersOrange")),
          runnersRed: Number(data.get("runnersRed")),
        },
        serviceRoutes: Object.fromEntries(Object.keys(routeLabels).map(kind => [kind, String(data.get("route-" + kind) || "RUNNERS")])),
        serviceButtons: {
          WATER: data.get("WATER") === "on",
          NAPKINS: data.get("NAPKINS") === "on",
          CUTLERY: data.get("CUTLERY") === "on",
          HIGH_CHAIR: data.get("HIGH_CHAIR") === "on",
          TAKEAWAY: data.get("TAKEAWAY") === "on",
          STAFF: data.get("STAFF") === "on",
        },
        restaurantInfo: {
          wifi: String(data.get("wifi") ?? ""),
          toilets: String(data.get("toilets") ?? ""),
          openingHours: String(data.get("openingHours") ?? ""),
          kosher: String(data.get("kosher") ?? ""),
          parking: String(data.get("parking") ?? ""),
        },
      });
      setMessage(copy.saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.failed);
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="station-board" dir={dir} aria-label={copy.title}>
      <header className="station-head"><h2>{copy.title}</h2></header>
      {offline && <p role="alert">{locale === "he" ? "אין חיבור. השמירה מושבתת." : locale === "ar" ? "لا يوجد اتصال. الحفظ متوقف." : locale === "ru" ? "Нет сети. Сохранение отключено." : "Offline. Saving is disabled."}</p>}
      {message ? <p className="login-notice" role="status">{message}</p> : null}
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      <form className="profile-form" onSubmit={(event) => void save(event)}>
        <label className="field"><span>{copy.name}</span><input name="name" defaultValue={restaurant.name} required /></label>
        <fieldset className="report-count">
          <legend>{copy.logo}</legend>
          <ImageUploadFields name="logoUrl" current={restaurant.logoUrl} locale={locale} disabled={busy} />
        </fieldset>
        {demoCheckout ? <label className="checkbox-field"><input name="gaiaPayments" type="checkbox" defaultChecked={restaurant.paymentProviderId === "demo"} />{copy.gaia}</label> : null}
        {payplusCheckout ? <label className="checkbox-field"><input name="payplus" type="checkbox" defaultChecked={restaurant.payplusPaymentsEnabled !== false} />{copy.payplus}</label> : null}
        <label className="checkbox-field"><input name="cash" type="checkbox" defaultChecked={restaurant.cashPaymentsEnabled} />{copy.cash}</label>
        <label className="checkbox-field"><input name="voice" type="checkbox" defaultChecked={restaurant.voiceEnabled !== false} />{copy.voice}</label>
        <label className="checkbox-field"><input name="storeTranscripts" type="checkbox" defaultChecked={restaurant.storeTranscripts !== false} />{copy.storeTranscripts}</label>
        <p className="muted-copy">{copy.storeTranscriptsHelp}</p>
        <label className="field"><span>{copy.retentionDays}</span><input name="retention" type="number" min="1" max="365" defaultValue={restaurant.transcriptRetentionDays || 30} required /></label>
        <label className="field"><span>{copy.language}</span>
          <select name="language" defaultValue={["he", "en", "ar", "ru"].includes(restaurant.defaultLanguage) ? restaurant.defaultLanguage : "he"}>
            <option value="he">עברית</option>
            <option value="en">English</option>
            <option value="ar">العربية</option>
            <option value="ru">Русский</option>
          </select>
        </label>
        <label className="field">
          <span>{locale === "he" ? "שפת ברירת המחדל של התחנות" : locale === "ar" ? "لغة المحطات الافتراضية" : locale === "ru" ? "Язык станций по умолчанию" : "Default station language"}</span>
          <select name="stationDisplayLanguage" defaultValue={restaurant.stationDisplayLanguage ?? "he"}>
            <option value="he">עברית</option><option value="en">English</option><option value="ar">العربية</option>
          </select>
        </label>
        <fieldset className="report-count">
          <legend>{copy.timers}</legend>
          <label className="field"><span>{copy.kitchen}</span>
            <input name="kitchenOrange" type="number" min="1" max="180" defaultValue={timers.kitchenOrange} required />
            <input name="kitchenRed" type="number" min="1" max="180" defaultValue={timers.kitchenRed} required />
          </label>
          <label className="field"><span>{copy.bar}</span>
            <input name="barOrange" type="number" min="1" max="180" defaultValue={timers.barOrange} required />
            <input name="barRed" type="number" min="1" max="180" defaultValue={timers.barRed} required />
          </label>
          <label className="field"><span>{copy.runners}</span>
            <input name="runnersOrange" type="number" min="1" max="180" defaultValue={timers.runnersOrange} required />
            <input name="runnersRed" type="number" min="1" max="180" defaultValue={timers.runnersRed} required />
          </label>
        </fieldset>
        <label className="field"><span>{copy.reminder}</span><input name="reminder" type="number" min="1" max="180" defaultValue={restaurant.approvalReminderMinutes} required /></label>
        <p className="muted-copy">{copy.reminderNote}</p>
        <fieldset className="report-count">
          <legend>{copy.shifts}</legend>
          <label className="field"><span>{copy.morning}</span>
            <input name="morningStart" type="time" defaultValue={restaurant.shiftHours?.morningStart ?? ""} />
            <input name="morningEnd" type="time" defaultValue={restaurant.shiftHours?.morningEnd ?? ""} />
          </label>
          <label className="field"><span>{copy.dinner}</span>
            <input name="dinnerStart" type="time" defaultValue={restaurant.shiftHours?.dinnerStart ?? ""} />
            <input name="dinnerEnd" type="time" defaultValue={restaurant.shiftHours?.dinnerEnd ?? ""} />
          </label>
        </fieldset>
        <label className="field"><span>{copy.cutoff}</span><input name="dayCutoff" type="time" defaultValue={restaurant.dayCutoff ?? ""} /></label>
        <p className="report-note">{copy.shiftNote}</p>
        <label className="field"><span>{copy.timezone}</span><input name="timezone" defaultValue={restaurant.timezoneConfigured ? restaurant.timezone : ""} placeholder="Asia/Jerusalem" /></label>
        {restaurant.timezoneConfigured ? null : <p className="report-note">{copy.timezoneNote}</p>}
        <fieldset className="report-count">
          <legend>{copy.info}</legend>
          <label className="field"><span>{copy.wifi}</span><input name="wifi" maxLength={200} defaultValue={restaurant.restaurantInfo.wifi} /></label>
          <label className="field"><span>{copy.toilets}</span><input name="toilets" maxLength={200} defaultValue={restaurant.restaurantInfo.toilets} /></label>
          <label className="field"><span>{copy.hours}</span><input name="openingHours" maxLength={200} defaultValue={restaurant.restaurantInfo.openingHours} /></label>
          <label className="field"><span>{copy.kosher}</span><input name="kosher" maxLength={200} defaultValue={restaurant.restaurantInfo.kosher} /></label>
          <label className="field"><span>{copy.parking}</span><input name="parking" maxLength={200} defaultValue={restaurant.restaurantInfo.parking} /></label>
        </fieldset>
        <fieldset className="report-count">
          <legend>{copy.buttons}</legend>
          {(["WATER", "NAPKINS", "CUTLERY", "HIGH_CHAIR", "TAKEAWAY", "STAFF"] as const).map((kind) => (
            <label key={kind} className="checkbox-field">
              <input name={kind} type="checkbox" defaultChecked={restaurant.serviceButtons[kind]} />
              {routeLabels[kind][locale === "he" ? 0 : locale === "ar" ? 2 : 1]}
            </label>
          ))}
        </fieldset>
        <fieldset className="report-count">
          <legend>{locale === "he" ? "ניתוב בקשות שירות" : locale === "ar" ? "توجيه طلبات الخدمة" : "Service request routing"}</legend>
          {Object.entries(routeLabels).map(([kind, labels]) => (
            <label className="field" key={kind}>
              <span>{labels[locale === "he" ? 0 : locale === "ar" ? 2 : 1]}</span>
              <select name={"route-" + kind} defaultValue={restaurant.serviceRoutes?.[kind] ?? "RUNNERS"}>
                {Object.entries(targets).map(([mode, names]) => <option key={mode} value={mode}>{names[locale === "he" ? 0 : locale === "ar" ? 2 : 1]}</option>)}
              </select>
            </label>
          ))}
        </fieldset>
        <button className="primary-action" type="submit" disabled={busy || offline}>{busy ? copy.saving : copy.save}</button>
      </form>
      <BranchServiceRouting restaurantId={restaurant.id} branches={branches} locale={locale} offline={offline} />
    </section>
  );
}

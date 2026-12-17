import { updateRestaurantProfile, DEFAULT_STATION_TIMERS, type RestaurantProfile } from "@voice-iot-waiter/firebase-data";
import { httpsCallable } from "firebase/functions";
import { useEffect, useState, type FormEvent } from "react";
import { getDb, getFirebaseFunctions } from "./firebase";

const COPY = {
  en: {
    title: "Settings",
    name: "Restaurant name",
    logo: "Logo address",
    gaia: "Demo Card (test only)",
    cash: "Cash",
    voice: "Gaia voice",
    language: "Staff screen language",
    timers: "Station timers (orange / red minutes)",
    kitchen: "Kitchen",
    bar: "Bar",
    runners: "Runners",
    reminder: "Approval reminder (minutes)",
    memory: "Returning-guest memory",
    memoryNote: "Stored only. Guest memory is not active.",
    autoOpen: "Auto-open free tables on scan",
    autoNote: "Stored only. Tables still open from the hostess.",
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
    voice: "קול של גאיה",
    language: "שפת מסכי הצוות",
    timers: "שעוני תחנות (כתום / אדום, בדקות)",
    kitchen: "מטבח",
    bar: "בר",
    runners: "רצים",
    reminder: "תזכורת אישור (דקות)",
    memory: "זיכרון אורח חוזר",
    memoryNote: "נשמר בלבד. זיכרון האורח לא פעיל.",
    autoOpen: "פתיחה אוטומטית בסריקה",
    autoNote: "נשמר בלבד. השולחן עדיין נפתח מהמארחת.",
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
    voice: "Голос Gaia",
    language: "Язык экранов персонала",
    timers: "Таймеры станций (оранжевый / красный, минуты)",
    kitchen: "Кухня",
    bar: "Бар",
    runners: "Раннеры",
    reminder: "Напоминание об одобрении (минуты)",
    memory: "Память постоянного гостя",
    memoryNote: "Только сохраняется. Память гостя не включена.",
    autoOpen: "Открывать свободный стол по QR",
    autoNote: "Только сохраняется. Стол по-прежнему открывает хостес.",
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
} as const;

function copyFor(locale: string) {
  if (locale === "he") return COPY.he;
  if (locale === "ru") return COPY.ru;
  return COPY.en;
}

export function AdminSettings({ restaurant, locale, dir }: { restaurant: RestaurantProfile; locale: string; dir: "rtl" | "ltr" }) {
  const copy = copyFor(locale);
  const timers = restaurant.stationTimers ?? DEFAULT_STATION_TIMERS;
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [demoCheckout, setDemoCheckout] = useState(false);

  useEffect(() => {
    let active = true;
    const callable = httpsCallable<Record<string, never>, { demoCheckout: boolean }>(getFirebaseFunctions(), "getPaymentCapabilities");
    void callable({}).then(({ data }) => {
      if (active) setDemoCheckout(data.demoCheckout === true);
    }).catch(() => {
      if (active) setDemoCheckout(false);
    });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await updateRestaurantProfile(getDb(), restaurant.id, {
        name: String(data.get("name") ?? "").trim(),
        logoUrl: String(data.get("logoUrl") ?? "").trim(),
        ...(demoCheckout ? { paymentProviderId: data.get("gaiaPayments") === "on" ? "demo" : "none" } : {}),
        cashPaymentsEnabled: data.get("cash") === "on",
        voiceEnabled: data.get("voice") === "on",
        defaultLanguage: language,
        supportedLanguages: Array.from(new Set([language, ...restaurant.supportedLanguages])),
        ...(String(data.get("timezone") ?? "").trim() ? { timezone: String(data.get("timezone") ?? "").trim() } : {}),
        approvalReminderMinutes: Number(data.get("reminder")),
        guestMemoryEnabled: data.get("memory") === "on",
        autoOpenOnScan: data.get("autoOpen") === "on",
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
      setBusy(false);
    }
  }

  return (
    <section className="station-board" dir={dir} aria-label={copy.title}>
      <header className="station-head"><h2>{copy.title}</h2></header>
      {message ? <p className="login-notice" role="status">{message}</p> : null}
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      <form className="profile-form" onSubmit={(event) => void save(event)}>
        <label className="field"><span>{copy.name}</span><input name="name" defaultValue={restaurant.name} required /></label>
        <label className="field"><span>{copy.logo}</span><input name="logoUrl" defaultValue={restaurant.logoUrl} /></label>
        {demoCheckout ? <label className="checkbox-field"><input name="gaiaPayments" type="checkbox" defaultChecked={restaurant.paymentProviderId === "demo"} />{copy.gaia}</label> : null}
        <label className="checkbox-field"><input name="cash" type="checkbox" defaultChecked={restaurant.cashPaymentsEnabled} />{copy.cash}</label>
        <label className="checkbox-field"><input name="voice" type="checkbox" defaultChecked={restaurant.voiceEnabled} />{copy.voice}</label>
        <label className="field"><span>{copy.language}</span>
          <select name="language" defaultValue={restaurant.defaultLanguage === "ru" ? "ru" : restaurant.defaultLanguage === "en" ? "en" : "he"}>
            <option value="he">עברית</option>
            <option value="en">English</option>
            <option value="ru">Русский</option>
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
        <label className="checkbox-field"><input name="memory" type="checkbox" defaultChecked={restaurant.guestMemoryEnabled} />{copy.memory}</label>
        <p className="report-note">{copy.memoryNote}</p>
        <label className="checkbox-field"><input name="autoOpen" type="checkbox" defaultChecked={restaurant.autoOpenOnScan} />{copy.autoOpen}</label>
        <p className="report-note">{copy.autoNote}</p>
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
              {kind}
            </label>
          ))}
        </fieldset>
        <button className="primary-action" type="submit" disabled={busy}>{busy ? copy.saving : copy.save}</button>
      </form>
    </section>
  );
}

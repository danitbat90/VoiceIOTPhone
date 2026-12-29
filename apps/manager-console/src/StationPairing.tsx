import type { PreparationStationType } from "@voice-iot-waiter/firebase-data";
import { httpsCallable } from "firebase/functions";
import { useEffect, useState } from "react";
import { entryQrSvg } from "./entryQr";
import { getFirebaseFunctions } from "./firebase";
import type { DeviceMode } from "./StationConsole";
import { effectiveStationType, storedStationType } from "./stationTickets";

interface Station { id: string; name: string; stationType?: PreparationStationType | null }
interface StationInput { restaurantId: string; branchId: string; name: string; stationType: PreparationStationType }
export interface StationDeviceStatus {
  id: string;
  mode: DeviceMode;
  stationId: string | null;
  online: boolean;
  lastSeenMs: number | null;
}

export interface StationPairingServices {
  createStation: (input: StationInput) => Promise<Station>;
  updateStation: (input: StationInput & { stationId: string }) => Promise<Station>;
  listStations: (input: { restaurantId: string; branchId: string }) => Promise<Station[]>;
  listDevices: (input: { restaurantId: string; branchId: string }) => Promise<StationDeviceStatus[]>;
  createInvite: (input: { restaurantId: string; branchId: string; mode: DeviceMode; stationId: string; replace?: boolean; persistent?: boolean }) => Promise<{ secret: string }>;
  revokeDevice: (deviceId: string) => Promise<void>;
  copyText: (value: string) => Promise<void>;
  openLink: (url: string) => void;
  confirm: (message: string) => boolean;
  createQrSvg: (url: string) => Promise<string>;
  origin: string;
  path: string;
}

export function stationLinkUrl(origin: string, path: string, secret: string): string {
  const url = new URL(path || "/", origin);
  url.hash = new URLSearchParams({ station: secret }).toString();
  return url.href;
}

export function offlineStationGroups(devices: readonly StationDeviceStatus[]) {
  const groups = new Map<string, { mode: DeviceMode; stationId: string | null; online: boolean; lastSeenMs: number | null }>();
  for (const device of devices) {
    const key = `${device.mode}:${device.stationId ?? ""}`;
    const group = groups.get(key);
    groups.set(key, { mode: device.mode, stationId: device.stationId,
      online: device.online || group?.online === true, lastSeenMs: Math.max(device.lastSeenMs ?? 0, group?.lastSeenMs ?? 0) || null });
  }
  return [...groups.entries()].filter(([, group]) => !group.online);
}

async function saveStation(input: StationInput & { stationId?: string }): Promise<Station> {
  const { data } = await httpsCallable<typeof input, { stationId: string; name: string; stationType?: PreparationStationType }>(
    getFirebaseFunctions(), "upsertPreparationStation",
  )(input);
  return { id: data.stationId, name: data.name, stationType: storedStationType(data.stationType) ?? input.stationType };
}

function defaultServices(): StationPairingServices {
  return {
    origin: window.location.origin,
    path: `${window.location.pathname}${window.location.search}`,
    createStation: saveStation,
    updateStation: saveStation,
    listStations: async (input) => {
      const { data } = await httpsCallable<typeof input, { stations: Station[] }>(getFirebaseFunctions(), "listKitchenStations")(input);
      return data.stations;
    },
    listDevices: async (input) => {
      const { data } = await httpsCallable<typeof input, { devices: StationDeviceStatus[] }>(getFirebaseFunctions(), "listStationDevices")(input);
      return data.devices;
    },
    createInvite: async (input) => {
      const { data } = await httpsCallable<typeof input, { secret: string }>(getFirebaseFunctions(), "createStationInvite")(input);
      return data;
    },
    revokeDevice: async (deviceId) => {
      await httpsCallable(getFirebaseFunctions(), "revokeStationDevice")({ deviceId });
    },
    copyText: async (value) => {
      if (!navigator.clipboard?.writeText) throw new Error("copy-unavailable");
      await navigator.clipboard.writeText(value);
    },
    openLink: (url) => { window.open(url, "_blank", "noopener,noreferrer"); },
    confirm: (message) => window.confirm(message),
    createQrSvg: entryQrSvg,
  };
}

export function StationPairing({ restaurantId, branchId, locale, services, allowCreate = false, allowReplace = false }: {
  allowCreate?: boolean;
  allowReplace?: boolean;
  restaurantId: string;
  branchId: string;
  locale: string;
  services?: Partial<StationPairingServices>;
}) {
  const api = { ...defaultServices(), ...services };
  const tr = (he: string, en: string, ru: string, ar: string) => (
    locale === "he" ? he : locale === "ru" ? ru : locale === "ar" ? ar : en
  );
  const [newStation, setNewStation] = useState("");
  const [newType, setNewType] = useState<PreparationStationType>("KITCHEN");
  const [editing, setEditing] = useState<{ id: string; name: string; stationType: PreparationStationType } | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<DeviceMode>("KITCHEN");
  const [stationId, setStationId] = useState("");
  const [stations, setStations] = useState<Station[]>([]);
  const [devices, setDevices] = useState<StationDeviceStatus[]>([]);
  const [link, setLink] = useState("");
  const [persistentLink, setPersistentLink] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const requiresStation = mode === "KITCHEN" || mode === "BAR";
  const modes: Array<[DeviceMode, string]> = [
    ["KITCHEN", tr("מטבח", "Kitchen", "Кухня", "المطبخ")], ["BAR", tr("בר", "Bar", "Бар", "البار")],
    ["RUNNERS", tr("ראנרים", "Runners", "Раннеры", "النوادل")], ["HOSTESS", tr("מארחת", "Hostess", "Хостес", "الاستقبال")],
  ];
  const typeLabel = tr("סוג תחנה", "Station type", "Тип станции", "نوع المحطة");
  const typeOptions = modes.slice(0, 2).map(([value, label]) => <option key={value} value={value}>{label}</option>);
  // Legacy untyped stations stay available on either display.
  const pairable = stations.filter((station) => (storedStationType(station.stationType) ?? mode) === mode);
  const selected = stations.find((station) => station.id === stationId);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void api.listStations({ restaurantId, branchId }).then((rows) => {
      if (active) setStations(current => [...rows, ...current.filter(station => !rows.some(row => row.id === station.id))]);
    }).catch(() => { if (active) setError(tr("לא ניתן לטעון תחנות", "Stations could not be loaded.", "Не удалось загрузить станции.", "تعذر تحميل المحطات.")); });
    const reload = () => void api.listDevices({ restaurantId, branchId }).then((rows) => {
      if (active) setDevices(rows);
    }).catch(() => { if (active) setError(tr("לא ניתן לטעון טאבלטים", "Station tablets could not be loaded.", "Не удалось загрузить планшеты.", "تعذر تحميل أجهزة المحطات.")); });
    reload();
    const timer = window.setInterval(reload, 6000);
    return () => { active = false; window.clearInterval(timer); };
  }, [open, restaurantId, branchId]);

  useEffect(() => {
    if (!showQr || !link) {
      setQr(null);
      return;
    }
    let cancelled = false;
    void api.createQrSvg(link).then((svg) => { if (!cancelled) setQr(svg); }).catch(() => { if (!cancelled) setQr(null); });
    return () => { cancelled = true; };
  }, [showQr, link]);

  async function create(replace: boolean, persistent = false) {
    if (replace && !allowReplace) return;
    if (replace && !api.confirm(tr(
      "להחליף את קישור התחנה? הטאבלטים הנוכחיים יאבדו גישה. הכרטיסים נשארים על הלוח.",
      "Replace this station link? Current tablets will lose access. Tickets stay on the board.",
      "Заменить ссылку станции? Текущие планшеты потеряют доступ. Заказы останутся на экране.",
      "استبدال رابط المحطة؟ ستفقد الأجهزة الحالية الوصول. تبقى الطلبات على اللوحة.",
    ))) return;
    setError("");
    setLink("");
    setCopied(false);
    setShowQr(false);
    setBusy(true);
    try {
      const data = await api.createInvite({ restaurantId, branchId, mode, stationId, ...(replace ? { replace: true } : {}), ...(persistent ? { persistent: true } : {}) });
      if (!/^[a-f0-9]{64}$/.test(data.secret)) throw new Error("invalid-station-link");
      setPersistentLink(persistent);
      setLink(stationLinkUrl(api.origin, api.path, data.secret));
      const rows = await api.listDevices({ restaurantId, branchId });
      setDevices(rows);
    } catch {
      setError(tr("לא ניתן ליצור קישור תחנה", "Could not create the station link.", "Не удалось создать ссылку станции.", "تعذر إنشاء رابط المحطة."));
    } finally { setBusy(false); }
  }

  async function revoke(deviceId: string) {
    if (!api.confirm(tr(
      "לנתק את הטאבלט? הגישה תסתיים מיד.",
      "Disconnect this tablet? Access ends immediately.",
      "Отключить этот планшет? Доступ закончится сразу.",
      "قطع اتصال هذا الجهاز؟ سينتهي الوصول فوراً.",
    ))) return;
    setError("");
    setBusy(true);
    try {
      await api.revokeDevice(deviceId);
      setDevices((current) => current.filter((device) => device.id !== deviceId));
    } catch {
      setError(tr("לא ניתן לנתק את הטאבלט", "Could not disconnect the tablet.", "Не удалось отключить планшет.", "تعذر قطع اتصال الجهاز."));
    } finally { setBusy(false); }
  }

  return (
    <section className="floor-section">
      <button type="button" className="secondary-action" aria-expanded={open} onClick={() => setOpen(!open)}>
        {tr("ניהול טאבלטים לתחנות", "Manage station tablets", "Управление планшетами станций", "إدارة أجهزة المحطات")}
      </button>
      {open ? <div className="staff-order-entry">
        {error ? <p role="alert">{error}</p> : null}
        {allowCreate && <form className="operations-form" onSubmit={async event => {
          event.preventDefault();
          const name = newStation.trim();
          if (!name || busy) return;
          setBusy(true);
          setError("");
          try {
            const station = await api.createStation({ restaurantId, branchId, name, stationType: newType });
            setStations(rows => [...rows.filter(row => row.id !== station.id), station]
              .sort((a, b) => a.name.localeCompare(b.name)));
            setNewStation("");
            setNewType("KITCHEN");
            setMode(storedStationType(station.stationType) ?? newType);
            setStationId(station.id);
            setLink("");
            setShowQr(false);
          } catch {
            setError(tr("יצירת התחנה נכשלה. בדקו את שם התחנה ואת הסניף.", "Could not create the station. Check its name and branch.", "Не удалось создать станцию.", "تعذر إنشاء المحطة. تحقق من الاسم والفرع."));
          } finally {
            setBusy(false);
          }
        }}>
          <label>{tr("שם תחנת ההכנה", "Preparation station name", "Название станции", "اسم محطة التحضير")}
            <input value={newStation} onChange={event => setNewStation(event.target.value)} required maxLength={40} disabled={busy} />
          </label>
          <label>{typeLabel}
            <select value={newType} onChange={event => setNewType(event.target.value as PreparationStationType)} required disabled={busy}>
              {typeOptions}
            </select>
          </label>
          <button type="submit" disabled={busy || !newStation.trim()}>{tr("הוספת תחנה", "Add station", "Добавить станцию", "إضافة محطة")}</button>
        </form>}
        <label>{tr("מסך", "Display", "Экран", "الشاشة")}
          <select value={mode} onChange={(event) => { setMode(event.target.value as DeviceMode); setStationId(""); setEditing(null); setLink(""); setShowQr(false); }} disabled={busy}>
            {modes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {requiresStation ? <label>{tr("תחנת הכנה", "Preparation station", "Станция приготовления", "محطة التحضير")}
          <select value={stationId} onChange={(event) => { setStationId(event.target.value); setEditing(null); setLink(""); setShowQr(false); }} disabled={busy}>
            <option value="">{tr("בחר תחנה", "Choose station", "Выберите станцию", "اختر محطة")}</option>
            {pairable.map((station) => <option key={station.id} value={station.id}>{station.name}</option>)}
          </select>
        </label> : null}
        {allowCreate && requiresStation && selected && editing?.id !== selected.id ? (
          <button type="button" className="secondary-action" disabled={busy}
            onClick={() => setEditing({ id: selected.id, name: selected.name, stationType: effectiveStationType(selected) })}>
            {tr("עריכת תחנה", "Edit station", "Изменить станцию", "تعديل المحطة")}
          </button>
        ) : null}
        {allowCreate && requiresStation && editing && editing.id === stationId ? (
          <form className="operations-form" onSubmit={async event => {
            event.preventDefault();
            const name = editing.name.trim();
            if (!name || busy) return;
            setBusy(true);
            setError("");
            try {
              const station = await api.updateStation({ restaurantId, branchId, stationId: editing.id, name, stationType: editing.stationType });
              setStations(rows => rows.map(row => row.id === station.id ? station : row).sort((a, b) => a.name.localeCompare(b.name)));
              setMode(storedStationType(station.stationType) ?? editing.stationType);
              setEditing(null);
              setLink("");
              setShowQr(false);
            } catch {
              setError(tr("עדכון התחנה נכשל. בדקו את שם התחנה.", "Could not update the station. Check its name.", "Не удалось обновить станцию.", "تعذر تحديث المحطة. تحقق من الاسم."));
            } finally {
              setBusy(false);
            }
          }}>
            <label>{tr("שם חדש לתחנה", "New station name", "Новое название станции", "الاسم الجديد للمحطة")}
              <input value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} required maxLength={40} disabled={busy} />
            </label>
            <label>{typeLabel}
              <select value={editing.stationType} onChange={event => setEditing({ ...editing, stationType: event.target.value as PreparationStationType })} required disabled={busy}>
                {typeOptions}
              </select>
            </label>
            <button type="submit" disabled={busy || !editing.name.trim()}>{tr("שמירת תחנה", "Save station", "Сохранить станцию", "حفظ المحطة")}</button>
            <button type="button" className="secondary-action" disabled={busy} onClick={() => setEditing(null)}>{tr("ביטול", "Cancel", "Отмена", "إلغاء")}</button>
          </form>
        ) : null}
        <button type="button" className="secondary-action" disabled={busy || (requiresStation && !stationId)} onClick={() => void create(false, true)}>
          {tr("קישור קבוע לתחנה", "Get station link", "Постоянная ссылка станции", "رابط دائم للمحطة")}
        </button>
        <button type="button" className="secondary-action" disabled={busy || (requiresStation && !stationId)} onClick={() => void create(false)}>
          {tr("צור קישור חד פעמי", "Create one-time link", "Создать одноразовую ссылку", "إنشاء رابط لمرة واحدة")}
        </button>
        {allowReplace ? <button type="button" className="secondary-action" disabled={busy || (requiresStation && !stationId)} onClick={() => void create(true, !link || persistentLink)}>
          {tr("החלפת קישור תחנה", "Replace station link", "Заменить ссылку станции", "استبدال رابط المحطة")}
        </button> : null}
        {link ? <>
          <label>{persistentLink ? tr("כתובת התחנה, תקפה עד להחלפה", "Station address, valid until replaced", "Адрес станции, действителен до замены", "عنوان المحطة، صالح حتى الاستبدال") : tr("קישור לטאבלט תקף ל-10 דקות", "Tablet link valid for 10 minutes", "Ссылка действительна 10 минут", "رابط الجهاز صالح لـ 10 دقائق")}
            <input value={link} readOnly onFocus={(event) => event.currentTarget.select()} />
          </label>
          {persistentLink ? <small>{allowReplace
            ? tr("יש לשתף רק עם טאבלטים מורשים. החליפו את הקישור אם נחשף.", "Share only with authorized tablets. Replace the link if it is exposed.", "Передавайте ссылку только разрешённым планшетам. Замените ссылку при её раскрытии.", "شارك فقط مع الأجهزة المصرح بها. استبدل الرابط إذا تسرّب.")
            : tr("יש לשתף רק עם טאבלטים מורשים. אם הקישור נחשף, בקשו מבעל המסעדה להחליף אותו.", "Share only with authorized tablets. Ask the restaurant owner to replace the link if it is exposed.", "Передавайте ссылку только разрешённым планшетам. Если ссылка раскрыта, попросите владельца ресторана заменить её.", "شارك فقط مع الأجهزة المصرح بها. إذا تسرّب الرابط، اطلب من مالك المطعم استبداله.")}</small> : null}
          <button type="button" className="secondary-action" onClick={() => void api.copyText(link).then(() => setCopied(true)).catch(() => setError(tr("אפשר להעתיק ידנית מהשדה", "Copy the link from the field.", "Скопируйте ссылку из поля.", "انسخ الرابط من الحقل يدوياً.")))}>
            {copied ? tr("הועתק", "Copied", "Скопировано", "تم النسخ") : tr("העתק קישור", "Copy link", "Копировать", "نسخ الرابط")}
          </button>
          <button type="button" className="secondary-action" onClick={() => api.openLink(link)}>
            {tr("פתיחת קישור", "Open link", "Открыть ссылку", "فتح الرابط")}
          </button>
          <button type="button" className="secondary-action" onClick={() => setShowQr((value) => !value)}>
            {tr("הצגת QR", "Show QR", "Показать QR", "عرض QR")}
          </button>
          {showQr && qr ? <div className="table-entry-qr" role="img" aria-label={tr("QR לתחנה", "Station QR", "QR станции", "رمز QR للمحطة")} dangerouslySetInnerHTML={{ __html: qr }} /> : null}
        </> : null}
        {devices.length ? <ul className="floor-lines">
          {devices.map((device) => <li key={device.id}>
            <span>{modes.find(([value]) => value === device.mode)?.[1]} {stations.find((station) => station.id === device.stationId)?.name}</span>
            <small>{device.id.slice(-6)} · {device.online ? tr("מחובר", "Online", "В сети", "متصل") : tr("מנותק", "Offline", "Не в сети", "غير متصل")}</small>
            {device.lastSeenMs !== null ? <small>{tr("חיבור אחרון", "Last seen", "Последнее подключение", "آخر اتصال")}: <time dateTime={new Date(device.lastSeenMs).toISOString()}>{new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(device.lastSeenMs)}</time></small> : null}
            <button type="button" className="secondary-action" disabled={busy} onClick={() => void revoke(device.id)}>
              {tr("נתק טאבלט", "Disconnect tablet", "Отключить планшет", "قطع اتصال الجهاز")}
            </button>
          </li>)}
        </ul> : null}
      </div> : null}
    </section>
  );
}

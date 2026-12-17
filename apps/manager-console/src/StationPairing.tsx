import { httpsCallable } from "firebase/functions";
import { useEffect, useState } from "react";
import { getFirebaseFunctions } from "./firebase";
import type { DeviceMode } from "./StationConsole";

interface Station { id: string; name: string }
export interface StationDeviceStatus {
  id: string;
  mode: DeviceMode;
  stationId: string | null;
  online: boolean;
  lastSeenMs: number | null;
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

export function StationPairing({ restaurantId, branchId, locale }: {
  restaurantId: string;
  branchId: string;
  locale: string;
}) {
  const tr = (he: string, en: string, ru: string) => locale === "he" ? he : locale === "ru" ? ru : en;
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<DeviceMode>("KITCHEN");
  const [stationId, setStationId] = useState("");
  const [stations, setStations] = useState<Station[]>([]);
  const [devices, setDevices] = useState<StationDeviceStatus[]>([]);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const requiresStation = mode === "KITCHEN" || mode === "BAR";
  const modes: Array<[DeviceMode, string]> = [
    ["KITCHEN", tr("מטבח", "Kitchen", "Кухня")], ["BAR", tr("בר", "Bar", "Бар")],
    ["RUNNERS", tr("ראנרים", "Runners", "Раннеры")], ["HOSTESS", tr("מארחת", "Hostess", "Хостес")],
  ];

  useEffect(() => {
    if (!open) return;
    let active = true;
    const getStations = httpsCallable<{ restaurantId: string; branchId: string }, { stations: Station[] }>(getFirebaseFunctions(), "listKitchenStations");
    void getStations({ restaurantId, branchId }).then(({ data }) => {
      if (active) setStations(data.stations);
    }).catch((cause: unknown) => { if (active) setError(String(cause)); });
    const getDevices = httpsCallable<{ restaurantId: string; branchId: string }, { devices: StationDeviceStatus[] }>(getFirebaseFunctions(), "listStationDevices");
    const reload = () => void getDevices({ restaurantId, branchId }).then(({ data }) => {
      if (active) setDevices(data.devices);
    }).catch((cause: unknown) => { if (active) setError(String(cause)); });
    reload();
    const timer = window.setInterval(reload, 6000);
    return () => { active = false; window.clearInterval(timer); };
  }, [open, restaurantId, branchId]);

  async function create() {
    setError("");
    setLink("");
    setCopied(false);
    setBusy(true);
    try {
      const { data } = await httpsCallable<{
        restaurantId: string; branchId: string; mode: DeviceMode; stationId: string;
      }, { secret: string }>(getFirebaseFunctions(), "createStationInvite")({ restaurantId, branchId, mode, stationId });
      const url = new URL(location.href);
      url.hash = new URLSearchParams({ station: data.secret }).toString();
      setLink(url.href);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the station link.");
    } finally { setBusy(false); }
  }

  async function revoke(deviceId: string) {
    setError("");
    setBusy(true);
    try {
      await httpsCallable(getFirebaseFunctions(), "revokeStationDevice")({ deviceId });
      setDevices((current) => current.filter((device) => device.id !== deviceId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not disconnect the tablet.");
    } finally { setBusy(false); }
  }

  return (
    <section className="floor-section">
      <button type="button" className="secondary-action" aria-expanded={open} onClick={() => setOpen(!open)}>
        {tr("ניהול טאבלטים לתחנות", "Manage station tablets", "Управление планшетами станций")}
      </button>
      {open ? <div className="staff-order-entry">
        {error ? <p role="alert">{error}</p> : null}
        <label>{tr("מסך", "Display", "Экран")}
          <select value={mode} onChange={(event) => { setMode(event.target.value as DeviceMode); setStationId(""); setLink(""); }} disabled={busy}>
            {modes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {requiresStation ? <label>{tr("תחנת הכנה", "Preparation station", "Станция приготовления")}
          <select value={stationId} onChange={(event) => { setStationId(event.target.value); setLink(""); }} disabled={busy}>
            <option value="">{tr("בחר תחנה", "Choose station", "Выберите станцию")}</option>
            {stations.map((station) => <option key={station.id} value={station.id}>{station.name}</option>)}
          </select>
        </label> : null}
        <button type="button" className="secondary-action" disabled={busy || (requiresStation && !stationId)} onClick={() => void create()}>
          {tr("צור קישור חד פעמי", "Create one-time link", "Создать одноразовую ссылку")}
        </button>
        {link ? <>
          <label>{tr("קישור לטאבלט בתוקף ל־10 דקות", "Tablet link valid for 10 minutes", "Ссылка действительна 10 минут")}
            <input value={link} readOnly onFocus={(event) => event.currentTarget.select()} />
          </label>
          <button type="button" className="secondary-action" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => setError(tr("אפשר להעתיק ידנית מהשדה", "Copy the link from the field.", "Скопируйте ссылку из поля.")))}>
            {copied ? tr("הועתק", "Copied", "Скопировано") : tr("העתק קישור", "Copy link", "Копировать")}
          </button>
        </> : null}
        {devices.length ? <ul className="floor-lines">
          {devices.map((device) => <li key={device.id}>
            <span>{modes.find(([value]) => value === device.mode)?.[1]} {stations.find((station) => station.id === device.stationId)?.name}</span>
            <small>{device.id.slice(-6)} · {device.online ? tr("מחובר", "Online", "В сети") : tr("מנותק", "Offline", "Не в сети")}</small>
            <button type="button" className="secondary-action" disabled={busy} onClick={() => void revoke(device.id)}>
              {tr("נתק טאבלט", "Disconnect tablet", "Отключить планшет")}
            </button>
          </li>)}
        </ul> : null}
      </div> : null}
    </section>
  );
}

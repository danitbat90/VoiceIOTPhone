import { useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions } from "./firebase";
import { offlineStationGroups, type StationDeviceStatus } from "./StationPairing";

export function StationRecoveryAlerts({ restaurantId, branchId, locale }: {
  restaurantId: string;
  branchId: string;
  locale: string;
}) {
  const [devices, setDevices] = useState<StationDeviceStatus[]>([]);
  const [permission, setPermission] = useState(() => typeof Notification === "undefined" ? "denied" : Notification.permission);
  const notified = useRef(new Set<string>());
  const tr = (he: string, en: string, ru: string) => locale === "he" ? he : locale === "ru" ? ru : en;
  const label = tr("תחנה מנותקת", "Station offline", "Станция вне сети");
  const stationName = {
    KITCHEN: tr("מטבח", "Kitchen", "Кухня"), BAR: tr("בר", "Bar", "Бар"),
    RUNNERS: tr("ראנרים", "Runners", "Раннеры"), HOSTESS: tr("מארחת", "Hostess", "Хостес"),
  };
  const offline = offlineStationGroups(devices);

  useEffect(() => {
    let active = true;
    const query = httpsCallable<{ restaurantId: string; branchId: string }, { devices: StationDeviceStatus[] }>(
      getFirebaseFunctions(), "listStationDevices",
    );
    const refresh = () => void query({ restaurantId, branchId }).then(({ data }) => {
      if (active) setDevices(data.devices ?? []);
    }).catch(() => undefined);
    refresh();
    const timer = window.setInterval(refresh, 6000);
    return () => { active = false; window.clearInterval(timer); };
  }, [restaurantId, branchId]);

  useEffect(() => {
    if (permission !== "granted") return;
    for (const [key, group] of offline) {
      if (notified.current.has(key)) continue;
      try { new Notification(label, { body: stationName[group.mode], tag: `gaia-${branchId}-${key}` }); }
      catch { /* The in-app alert remains available on browsers without a notification constructor. */ }
    }
    notified.current = new Set(offline.map(([key]) => key));
  }, [offline, permission, label, stationName, branchId]);

  return <>
    {permission === "default" ? <button type="button" className="secondary-action"
      onClick={() => void Notification.requestPermission().then(setPermission).catch(() => setPermission("denied"))}>
      {tr("הפעל התראות תחנה", "Enable station alerts", "Включить уведомления станций")}
    </button> : null}
    {offline.map(([key, group]) => <p className="login-error" role="alert" key={key}>
      {label} · {stationName[group.mode]}
    </p>)}
  </>;
}

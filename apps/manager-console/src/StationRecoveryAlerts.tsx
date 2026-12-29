import { useEffect, useMemo, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions } from "./firebase";
import { managerPushLocalEnabled } from "./managerPushClient";
import { offlineStationGroups, type StationDeviceStatus } from "./StationPairing";
import { stationClockLocale, stationDir, stationText } from "./StationLine";

export function StationRecoveryAlerts({ restaurantId, branchId, locale, onDevices }: {
  restaurantId: string;
  branchId: string;
  locale: string;
  onDevices?: (devices: StationDeviceStatus[] | null) => void;
}) {
  const [snapshot, setSnapshot] = useState<{ scope: string; devices: StationDeviceStatus[] }>();
  const [stale, setStale] = useState(false);
  const [retry, setRetry] = useState(0);
  const [permission, setPermission] = useState(() => typeof Notification === "undefined" ? "denied" : Notification.permission);
  const notified = useRef(new Set<string>());
  const t = stationText(locale);
  const label = t("Station offline", "תחנה מנותקת", "المحطة غير متصلة", "Станция вне сети");
  const scope = `${restaurantId}/${branchId}`;
  const stationName = useMemo(() => {
    const tr = stationText(locale);
    return {
      KITCHEN: tr("Kitchen", "מטבח", "المطبخ", "Кухня"), BAR: tr("Bar", "בר", "البار", "Бар"),
      RUNNERS: tr("Runners", "ראנרים", "طاقم الخدمة", "Раннеры"), HOSTESS: tr("Hostess", "מארחת", "الاستقبال", "Хостес"),
    };
  }, [locale]);
  const offline = useMemo(() => offlineStationGroups(snapshot?.scope === scope ? snapshot.devices : []), [snapshot, scope]);

  useEffect(() => {
    let active = true;
    let pending = false;
    const query = httpsCallable<{ restaurantId: string; branchId: string }, { devices: StationDeviceStatus[] }>(
      getFirebaseFunctions(), "listStationDevices", { timeout: 10000 },
    );
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const { data } = await query({ restaurantId, branchId });
        if (!active) return;
        setSnapshot({ scope, devices: data.devices ?? [] });
        onDevices?.(data.devices ?? []);
        setStale(false);
      } catch {
        if (active) { setStale(true); onDevices?.(null); }
      } finally {
        pending = false;
      }
    };
    refresh();
    const timer = window.setInterval(refresh, 6000);
    return () => { active = false; window.clearInterval(timer); };
  }, [restaurantId, branchId, scope, retry, onDevices]);

  useEffect(() => {
    if (permission !== "granted" || stale || managerPushLocalEnabled()) return;
    for (const [key, group] of offline) {
      if (notified.current.has(`${scope}/${key}`)) continue;
      try { new Notification(label, { body: stationName[group.mode], tag: `gaia-${scope}-${key}` }); }
      catch { /* The in-app alert remains available on browsers without a notification constructor. */ }
    }
    notified.current = new Set(offline.map(([key]) => `${scope}/${key}`));
  }, [offline, permission, label, stationName, scope, stale]);

  return <div className="station-recovery" dir={stationDir(locale)} lang={locale}>
    {permission === "default" ? <button type="button" className="secondary-action"
      onClick={() => void Notification.requestPermission().then(setPermission).catch(() => setPermission("denied"))}>
      {t("Enable station alerts", "הפעל התראות תחנה", "تفعيل تنبيهات المحطة", "Включить уведомления станций")}
    </button> : null}
    {stale ? <p role="alert" className="login-error">
      {t("Station status unavailable · retrying", "מצב התחנות לא זמין · מנסה שוב", "حالة المحطات غير متاحة · إعادة المحاولة", "Статус станций недоступен · повтор")}
      {" "}
      <button type="button" className="secondary-action" onClick={() => setRetry((version) => version + 1)}>
        {t("Retry now", "נסו עכשיו", "إعادة المحاولة الآن", "Повторить сейчас")}
      </button>
    </p> : null}
    {offline.map(([key, group]) => <p className="login-error" role="alert" key={key}>
      {label} · {stationName[group.mode]}
      {group.lastSeenMs ? <> · {t("Last seen", "נראה לאחרונה", "آخر اتصال", "Последняя связь")}: <time dateTime={new Date(group.lastSeenMs).toISOString()}>{new Date(group.lastSeenMs).toLocaleString(stationClockLocale(locale))}</time></> : null}
    </p>)}
  </div>;
}

import { useEffect, useState } from "react";
import { onAuthStateChanged, signInAnonymously } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { DEFAULT_STATION_TIMERS, type StationTimers } from "@voice-iot-waiter/firebase-data";
import { LanguageSwitcher, useI18n } from "@voice-iot-waiter/i18n";
import { getDb, getFirebaseAuth, getFirebaseFunctions, initFirebase } from "./firebase";
import { KitchenBoard } from "./KitchenBoard";
import { RunnersBoard } from "./RunnersBoard";
import { SeatingBoard } from "./SeatingBoard";
import { NavigationGuardProvider } from "./navigationGuard";
import { platformLabels } from "./platformLabels";
import { useRestaurantThemeId } from "./useRestaurantTheme";

export type DeviceMode = "KITCHEN" | "BAR" | "RUNNERS" | "HOSTESS";
interface Device {
  active: boolean;
  mode: DeviceMode;
  restaurantId: string;
  branchId: string;
}

export function StationConsole() {
  const { locale, dir } = useI18n();
  const tr = (he: string, en: string, ru: string) => locale === "he" ? he : locale === "ru" ? ru : en;
  const [secret, setSecret] = useState(() => new URLSearchParams(location.hash.slice(1)).get("station") ?? "");
  const [device, setDevice] = useState<Device | null | undefined>(undefined);
  const [theme, setTheme] = useState<string | null>(null);
  const [timers, setTimers] = useState<StationTimers>(DEFAULT_STATION_TIMERS);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useRestaurantThemeId(theme);

  useEffect(() => {
    initFirebase();
    let stopDevice: (() => void) | undefined;
    const stopAuth = onAuthStateChanged(getFirebaseAuth(), (user) => {
      stopDevice?.();
      if (!user?.isAnonymous) { setDevice(null); return; }
      stopDevice = onSnapshot(doc(getDb(), "stationDevices", user.uid), (snapshot) => {
        const assignment = snapshot.data() as Device | undefined;
        setDevice(assignment?.active ? assignment : null);
      }, (cause) => { setDevice(null); setError(cause.message); });
    });
    return () => { stopDevice?.(); stopAuth(); };
  }, []);

  useEffect(() => {
    if (!device?.active) return;
    let alive = true;
    const loadAppearance = () => void httpsCallable<Record<string, never>, { themeId: string | null; stationTimers: StationTimers | null }>(
      getFirebaseFunctions(), "getStationAppearance",
    )({}).then(({ data }) => {
      if (alive) { setTheme(data.themeId); setTimers(data.stationTimers ?? DEFAULT_STATION_TIMERS); }
    }).catch(() => undefined);
    loadAppearance();
    const timer = window.setInterval(loadAppearance, 15000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [device?.active, device?.restaurantId, device?.branchId]);

  async function pair() {
    setBusy(true);
    setError("");
    try {
      const auth = getFirebaseAuth();
      if (auth.currentUser && !auth.currentUser.isAnonymous) {
        throw new Error(tr("פתחו את הקישור בדפדפן הטאבלט", "Open this link in the tablet browser.", "Откройте ссылку в браузере планшета."));
      }
      if (!auth.currentUser) await signInAnonymously(auth);
      await httpsCallable(getFirebaseFunctions(), "redeemStationInvite")({ secret });
      history.replaceState(null, "", "#station");
      setSecret("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Station setup failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!device) return (
    <div className="login-screen" dir={dir}>
      <section className="login">
        <LanguageSwitcher />
        <h1>{tr("מסך תחנה", "Station display", "Экран станции")}</h1>
        {error ? <p role="alert">{error}</p> : null}
        {device === undefined ? <p role="status">{tr("מתחבר", "Connecting", "Подключение")}</p> : null}
        {device === null && secret ? <button type="button" disabled={busy} onClick={() => void pair()}>
          {tr("חבר טאבלט לתחנה", "Connect this tablet", "Подключить планшет")}
        </button> : null}
        {device === null && !secret ? <p>{tr("יש לפתוח קישור תחנה חדש מהמנהל", "Open a new station link from your manager.", "Откройте новую ссылку от управляющего.")}</p> : null}
      </section>
    </div>
  );

  const scope = { restaurantId: device.restaurantId, branchId: device.branchId };
  return (
    <NavigationGuardProvider>
      <div className="app" dir={dir}>
        <header className="platform-topbar"><h1 className="brand">Gaia</h1><LanguageSwitcher /></header>
        {device.mode === "KITCHEN" || device.mode === "BAR" ? (
          <KitchenBoard {...scope} locale={locale} canCook mode={device.mode === "BAR" ? "bar" : "kitchen"} deviceTimers={timers} />
        ) : device.mode === "RUNNERS" ? (
          <RunnersBoard {...scope} he={locale === "he"} locale={locale} deviceTimers={timers} />
        ) : (
          <SeatingBoard {...scope} profile={{ ...scope, uid: "", role: "HOSTESS", displayName: "", email: "", active: true, restaurantIds: [] }}
            locale={locale} dir={dir} labels={platformLabels(locale)} tokenTables={[]} />
        )}
      </div>
    </NavigationGuardProvider>
  );
}

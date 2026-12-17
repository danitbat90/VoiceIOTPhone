import { useCallback, useEffect, useRef, useState } from "react";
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
  const [offline, setOffline] = useState(false);
  const [resync, setResync] = useState(0);
  const connectionLost = useRef(false);
  const audio = useRef<AudioContext | null>(null);
  const [sound, setSound] = useState(false);
  const chime = useCallback(() => {
    const context = audio.current;
    if (!context || context.state !== "running") return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 780;
    gain.gain.setValueAtTime(0.09, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.24);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.24);
  }, []);
  useEffect(() => () => { void audio.current?.close(); }, []);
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
    let syncing = false;
    const lostConnection = () => {
      if (!alive) return;
      connectionLost.current = true;
      setOffline(true);
    };
    const loadAppearance = () => {
      if (!navigator.onLine) { lostConnection(); return; }
      if (syncing) return;
      syncing = true;
      void httpsCallable<Record<string, never>, { themeId: string | null; stationTimers: StationTimers | null }>(
      getFirebaseFunctions(), "getStationAppearance", { timeout: 10000 },
    )({}).then(({ data }) => {
      if (!alive) return;
      setTheme(data.themeId);
      setTimers(data.stationTimers ?? DEFAULT_STATION_TIMERS);
      if (connectionLost.current) {
        connectionLost.current = false;
        setOffline(false);
        setResync((version) => version + 1);
      }
    }).catch(lostConnection).finally(() => { syncing = false; });
    };
    loadAppearance();
    const timer = window.setInterval(loadAppearance, 15000);
    window.addEventListener("online", loadAppearance);
    window.addEventListener("offline", lostConnection);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("online", loadAppearance);
      window.removeEventListener("offline", lostConnection);
    };
  }, [device?.active, device?.restaurantId, device?.branchId]);

  useEffect(() => {
    if (!device?.active || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined;
    let stopped = false;
    async function keepScreenOn() {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        const requested = await navigator.wakeLock.request("screen");
        if (stopped) await requested.release();
        else lock = requested;
      } catch {
        // Visibility changes allow another attempt when the platform releases the lock.
      }
    }
    void keepScreenOn();
    document.addEventListener("visibilitychange", keepScreenOn);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", keepScreenOn);
      void lock?.release();
    };
  }, [device?.active]);

  async function enableSound() {
    try {
      audio.current ??= new AudioContext();
      await audio.current.resume();
      setSound(true);
      chime();
    } catch {
      setSound(false);
    }
  }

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
        <header className="platform-topbar">
          <h1 className="brand">Gaia</h1>
          <div className="topbar-actions">
            {document.fullscreenEnabled ? <button type="button" className="secondary-action"
              onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)}>
              {tr("מסך מלא", "Full screen", "Полный экран")}
            </button> : null}
            {!sound && typeof AudioContext !== "undefined" ? <button type="button" className="secondary-action" onClick={() => void enableSound()}>
              {tr("הפעל צלילים", "Enable sounds", "Включить звуки")}
            </button> : null}
            <LanguageSwitcher />
          </div>
        </header>
        {offline ? <p className="login-error" role="alert">
          {tr("התחנה מנותקת. המסך יתרענן עם חזרת החיבור.", "Station offline. The display will refresh on reconnect.", "Станция вне сети. Экран обновится при подключении.")}
        </p> : null}
        <div key={resync} ref={(element) => { if (element) element.inert = offline; }}>
        {device.mode === "KITCHEN" || device.mode === "BAR" ? (
          <KitchenBoard {...scope} locale={locale} canCook mode={device.mode === "BAR" ? "bar" : "kitchen"} deviceTimers={timers} onChime={chime} />
        ) : device.mode === "RUNNERS" ? (
          <RunnersBoard {...scope} he={locale === "he"} locale={locale} deviceTimers={timers} onChime={chime} />
        ) : (
          <SeatingBoard {...scope} profile={{ ...scope, uid: "", role: "HOSTESS", displayName: "", email: "", active: true, restaurantIds: [] }}
            locale={locale} dir={dir} labels={platformLabels(locale)} tokenTables={[]} />
        )}
        </div>
      </div>
    </NavigationGuardProvider>
  );
}

import { ServiceQueue } from "./ServiceQueue";
import { useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged, signInAnonymously } from "firebase/auth";
import { doc, getDocFromServer, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { DEFAULT_STATION_TIMERS, type StationTimers } from "@voice-iot-waiter/firebase-data";
import { LanguageSwitcher, useI18n } from "@voice-iot-waiter/i18n";
import { stationDir } from "./StationLine";
import { getDb, getFirebaseAuth, getFirebaseFunctions, initFirebase } from "./firebase";
import { KitchenBoard } from "./KitchenBoard";
import { RunnersBoard } from "./RunnersBoard";
import { SeatingBoard } from "./SeatingBoard";
import { NavigationGuardProvider } from "./navigationGuard";
import { platformLabels } from "./platformLabels";
import { useRestaurantThemeId } from "./useRestaurantTheme";
import { stationClockLocale, stationText } from "./StationLine";

export type DeviceMode = "KITCHEN" | "BAR" | "RUNNERS" | "HOSTESS";
interface Device {
  active: boolean;
  mode: DeviceMode;
  restaurantId: string;
  branchId: string;
  stationId?: string;
}

const STATION_LOCALE_KEY = "gaia-station-locale";
const STATION_LOCALES = ["he", "en", "ar"] as const;
type StationLocale = (typeof STATION_LOCALES)[number];

function isStationLocale(value: string): value is StationLocale {
  return value === "he" || value === "en" || value === "ar";
}

function stationLocaleValue(value: string): StationLocale {
  return isStationLocale(value) ? value : "he";
}

function stationLocaleKey(device: Device) {
  return [STATION_LOCALE_KEY, device.restaurantId, device.branchId, device.mode, device.stationId ?? ""].join(":");
}

function readStoredStationLocale(device: Device): StationLocale | null {
  try {
    const stored = localStorage.getItem(stationLocaleKey(device));
    if (stored && isStationLocale(stored)) return stored;
  } catch {
    // Ignore private-mode storage failures.
  }
  return null;
}

export function StationConsole() {
  const { locale, dir } = useI18n();
  const [stationLocale, setStationLocale] = useState<StationLocale>("he");
  const t = stationText(locale);
  const [secret, setSecret] = useState(() => new URLSearchParams(location.hash.slice(1)).get("station") ?? "");
  const [device, setDevice] = useState<Device | null | undefined>(undefined);
  const [stationTitle, setStationTitle] = useState("");
  const assignmentKey = device ? stationLocaleKey(device) : "";
  useEffect(() => {
    if (!device) return;
    setStationLocale(readStoredStationLocale(device) ?? "he");
  }, [assignmentKey]);
  useEffect(() => {
    if (!device?.active || !device.stationId || (device.mode !== "KITCHEN" && device.mode !== "BAR")) {
      setStationTitle("");
      return;
    }
    let cancelled = false;
    const list = httpsCallable<{ restaurantId: string; branchId: string }, { stations: Array<{ id: string; name: string }> }>(
      getFirebaseFunctions(), "listKitchenStations", { timeout: 10000 },
    );
    void list({ restaurantId: device.restaurantId, branchId: device.branchId }).then(({ data }) => {
      if (cancelled) return;
      setStationTitle(data.stations.find((row) => row.id === device.stationId)?.name ?? "");
    }).catch(() => {
      if (!cancelled) setStationTitle("");
    });
    return () => { cancelled = true; };
  }, [device?.active, device?.restaurantId, device?.branchId, device?.stationId, device?.mode]);
  const [theme, setTheme] = useState<string | null>(null);
  const [timers, setTimers] = useState<StationTimers>(DEFAULT_STATION_TIMERS);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [assignmentStale, setAssignmentStale] = useState(false);
  const [wakeFailed, setWakeFailed] = useState(false);
  const [fullscreenFailed, setFullscreenFailed] = useState(false);
  const [soundFailed, setSoundFailed] = useState(false);
  const [wakeRetry, setWakeRetry] = useState(0);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [resync, setResync] = useState(0);
  const [appearanceRetry, setAppearanceRetry] = useState(0);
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
  useEffect(() => () => {
    if (audio.current) {
      audio.current.onstatechange = null;
      void audio.current.close();
    }
  }, []);
  useRestaurantThemeId(theme);

  useEffect(() => {
    const syncInvite = () => {
      const next = new URLSearchParams(location.hash.slice(1)).get("station") ?? "";
      if (next) setSecret(next);
    };
    window.addEventListener("hashchange", syncInvite);
    return () => window.removeEventListener("hashchange", syncInvite);
  }, []);

  useEffect(() => {
    initFirebase();
    let stopDevice: (() => void) | undefined;
    let deviceUid = "";
    let recoverTimer = 0;
    let deviceVersion = 0;
    let identityVersion = 0;
    const invalidate = () => { deviceVersion++; window.clearTimeout(recoverTimer); };
    const applyDeviceSnapshot = (snapshot: { metadata: { fromCache: boolean }; data: () => Device | undefined }) => {
      setAssignmentStale(snapshot.metadata.fromCache);
      if (snapshot.metadata.fromCache) {
        connectionLost.current = true;
        setOffline(true);
        return;
      }
      const assignment = snapshot.data();
      setDevice(assignment?.active ? assignment : null);
      if (navigator.onLine) {
        const recovering = connectionLost.current;
        connectionLost.current = false;
        setOffline(false);
        if (recovering) {
          setResync((version) => version + 1);
          setAppearanceRetry((version) => version + 1);
        }
      }
    };
    const refreshDeviceFromServer = (attempt = 0) => {
      if (!deviceUid) return;
      if (!navigator.onLine) {
        if (attempt < 10) recoverTimer = window.setTimeout(() => refreshDeviceFromServer(attempt + 1), 400);
        return;
      }
      const version = ++deviceVersion;
      void getDocFromServer(doc(getDb(), "stationDevices", deviceUid)).then((snapshot) => {
        if (version !== deviceVersion || !navigator.onLine) return;
        applyDeviceSnapshot({ metadata: { fromCache: false }, data: () => snapshot.data() as Device | undefined });
      }).catch(() => {
        if (version !== deviceVersion) return;
        if (attempt < 10) recoverTimer = window.setTimeout(() => refreshDeviceFromServer(attempt + 1), 400);
        else {
          connectionLost.current = true;
          setOffline(true);
        }
      });
    };
    const stopAuth = onAuthStateChanged(getFirebaseAuth(), (user) => {
      const identity = ++identityVersion;
      invalidate();
      stopDevice?.();
      deviceUid = "";
      setDevice(undefined);
      if (!user?.isAnonymous) { setDevice(null); return; }
      deviceUid = user.uid;
      stopDevice = onSnapshot(doc(getDb(), "stationDevices", user.uid), { includeMetadataChanges: true }, (snapshot) => {
        if (identity !== identityVersion) return;
        if (!snapshot.metadata.fromCache) invalidate();
        applyDeviceSnapshot({ metadata: snapshot.metadata, data: () => snapshot.data() as Device | undefined });
      }, (cause) => {
        if (identity !== identityVersion) return;
        invalidate();
        deviceUid = "";
        setDevice(null);
        setError(cause.message);
      });
    });
    const blockDisconnected = () => { invalidate(); setAssignmentStale(true); };
    const recoverConnection = () => { invalidate(); refreshDeviceFromServer(); };
    window.addEventListener("offline", blockDisconnected);
    window.addEventListener("online", recoverConnection);
    return () => {
      identityVersion++;
      invalidate();
      window.removeEventListener("offline", blockDisconnected);
      stopDevice?.();
      stopAuth();
      window.clearTimeout(recoverTimer);
      window.removeEventListener("online", recoverConnection);
    };
  }, []);

  useEffect(() => {
    if (!device?.active) return;
    let alive = true;
    let syncing = false;
    let generation = 0;
    const lostConnection = () => {
      if (!alive) return;
      generation++;
      syncing = false;
      connectionLost.current = true;
      setOffline(true);
    };
    const loadAppearance = () => {
      if (!alive || !navigator.onLine) { lostConnection(); return; }
      if (syncing) return;
      syncing = true;
      const version = generation;
      void httpsCallable<Record<string, never>, { themeId: string | null; stationTimers: StationTimers | null; stationDisplayLanguage?: string }>(
      getFirebaseFunctions(), "getStationAppearance", { timeout: 10000 },
    )({}).then(({ data }) => {
      if (!alive || generation !== version) return;
      setLastSync(Date.now());
      setTheme(data.themeId);
      setTimers(data.stationTimers ?? DEFAULT_STATION_TIMERS);
      setStationLocale(readStoredStationLocale(device) ?? stationLocaleValue(data.stationDisplayLanguage ?? "he"));
      if (connectionLost.current) {
        connectionLost.current = false;
        setOffline(false);
        setResync((version) => version + 1);
      }
    }).catch((cause: unknown) => {
      if (!alive || generation !== version) return;
      if (cause && typeof cause === "object" && "code" in cause && ["functions/permission-denied", "functions/unauthenticated"].includes(String(cause.code))) {
        setDevice(null);
        return;
      }
      lostConnection();
    }).finally(() => { if (version === generation) syncing = false; });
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
  }, [device?.active, device?.restaurantId, device?.branchId, device?.stationId, device?.mode, appearanceRetry]);

  useEffect(() => {
    if (!device?.active || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined;
    let stopped = false;
    async function keepScreenOn() {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        const requested = await navigator.wakeLock.request("screen");
        if (stopped) await requested.release();
        else {
          lock = requested;
          setWakeFailed(false);
          lock.addEventListener("release", () => { if (!stopped) setWakeFailed(true); }, { once: true });
        }
      } catch {
        if (!stopped) setWakeFailed(true);
      }
    }
    void keepScreenOn();
    document.addEventListener("visibilitychange", keepScreenOn);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", keepScreenOn);
      void lock?.release();
    };
  }, [device?.active, wakeRetry]);

  async function enableSound() {
    try {
      audio.current ??= new AudioContext();
      audio.current.onstatechange = () => setSound(audio.current?.state === "running");
      await audio.current.resume();
      setSound(audio.current.state === "running");
      setSoundFailed(audio.current.state !== "running");
      chime();
    } catch {
      setSound(false);
      setSoundFailed(true);
    }
  }

  async function pair() {
    setBusy(true);
    setError("");
    try {
      const auth = getFirebaseAuth();
      if (auth.currentUser && !auth.currentUser.isAnonymous) {
        throw new Error(t("Open this link in the tablet browser.", "פתחו את הקישור בדפדפן הטאבלט", "افتح الرابط في متصفح الجهاز اللوحي.", "Откройте ссылку в браузере планшета."));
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

  const blocked = offline || assignmentStale;
  const kitchenBar = device?.mode === "KITCHEN" || device?.mode === "BAR";
  const boardLocale = stationLocale;
  const boardDir = stationDir(stationLocale);
  const boardText = stationText(boardLocale);
  const changeStationLocale = (next: string) => {
    const locale = stationLocaleValue(next);
    setStationLocale(locale);
    try { if (device) localStorage.setItem(stationLocaleKey(device), locale); } catch { /* Ignore private-mode storage failures. */ }
  };
  if (!device) return (
    <div className="login-screen" dir={dir}>
      <section className="login">
        <LanguageSwitcher />
        <h1>{t("Station display", "מסך תחנה", "شاشة المحطة", "Экран станции")}</h1>
        {error ? <p role="alert">{error}</p> : null}
        {device === undefined ? <p role="status">{offline ? t("Station offline", "תחנה מנותקת", "المحطة غير متصلة", "Станция вне сети") : t("Connecting", "מתחבר", "جارٍ الاتصال", "Подключение")}</p> : null}
        {device === null && secret ? <button type="button" disabled={busy} onClick={() => void pair()}>
          {t("Connect this tablet", "חבר טאבלט לתחנה", "توصيل هذا الجهاز", "Подключить планшет")}
        </button> : null}
        {device === null && !secret ? <p>{t("Open a new station link from your manager.", "יש לפתוח קישור תחנה חדש מהמנהל", "افتح رابط محطة جديدًا من المدير.", "Откройте новую ссылку от управляющего.")}</p> : null}
      </section>
    </div>
  );

  const scope = { restaurantId: device.restaurantId, branchId: device.branchId };
  return (
    <NavigationGuardProvider>
      <div className="app station-kiosk" dir={boardDir} lang={boardLocale}>
        <header className="platform-topbar">
          <h1 className="brand">Gaia</h1>
          <div className="topbar-actions">
            {document.fullscreenEnabled ? <button type="button" className="secondary-action"
              onClick={() => void document.documentElement.requestFullscreen().then(() => setFullscreenFailed(false)).catch(() => setFullscreenFailed(true))}>
              {boardText("Full screen", "מסך מלא", "ملء الشاشة", "Полный экран")}
            </button> : null}
            {!sound && typeof AudioContext !== "undefined" ? <button type="button" className="secondary-action" onClick={() => void enableSound()}>
              {boardText("Enable sounds", "הפעל צלילים", "تفعيل الأصوات", "Включить звуки")}
            </button> : null}
            {wakeFailed ? <button type="button" className="secondary-action" onClick={() => setWakeRetry((n) => n + 1)}>
              {boardText("Retry keeping screen on", "נסו שוב להשאיר את המסך פעיל", "إعادة محاولة إبقاء الشاشة مضاءة", "Повторить запрет сна")}
            </button> : null}
            {kitchenBar ? null : <div className="lang-switch" role="group" aria-label={boardText("Station language", "שפת התחנה", "لغة المحطة", "Язык станции")}>
              {[["he", "עברית"], ["en", "English"], ["ar", "العربية"]].map(([code, label]) =>
                <button key={code} type="button" className={boardLocale === code ? "lang-btn is-active" : "lang-btn"}
                  aria-pressed={boardLocale === code} onClick={() => changeStationLocale(code)}>{label}</button>)}
            </div>}
          </div>
        </header>
        {(!navigator.wakeLock || !document.fullscreenEnabled || fullscreenFailed || typeof AudioContext === "undefined" || soundFailed) ?
          <p role="status" className="station-limitations">
            {!navigator.wakeLock ? boardText("Screen may sleep. ", "המסך עלול לכבות. ", "قد تنطفئ الشاشة. ", "Экран может погаснуть. ") : null}
            {!document.fullscreenEnabled || fullscreenFailed ? boardText("Full screen unavailable. ", "מסך מלא לא זמין. ", "ملء الشاشة غير متاح. ", "Полный экран недоступен. ") : null}
            {typeof AudioContext === "undefined" || soundFailed ? boardText("Sound unavailable.", "צלילים לא זמינים.", "الصوت غير متاح.", "Звук недоступен.") : null}
          </p> : null}
        {device.mode === "HOSTESS" && !blocked && lastSync ? <span className="station-live">
          <i />{boardText("online", "מחובר", "متصل", "в сети")} · {new Date(lastSync).toLocaleTimeString(stationClockLocale(boardLocale), { hour: "2-digit", minute: "2-digit" })}
        </span> : null}
        {kitchenBar && !blocked && lastSync ? <span className="station-live">
          <i />{boardText("online", "מחובר", "متصل", "в сети")} · {stationTitle || (device.mode === "BAR" ? boardText("Bar", "בר", "البار", "Бар") : boardText("Kitchen", "מטבח", "المطبخ", "Кухня"))} · {new Date(lastSync).toLocaleTimeString(stationClockLocale(boardLocale), { hour: "2-digit", minute: "2-digit" })}
        </span> : null}
        {blocked ? <p className="login-error" role="alert">
          {boardText("Station offline. The display will refresh on reconnect.", "התחנה מנותקת. המסך יתרענן עם חזרת החיבור.", "المحطة غير متصلة. سيتم التحديث عند عودة الاتصال.", "Станция вне сети. Экран обновится при подключении.")}
          {lastSync ? ` ${boardText("Last sync", "סנכרון אחרון", "آخر مزامنة", "Последнее обновление")}: ${new Date(lastSync).toLocaleTimeString(stationClockLocale(boardLocale))}` : null}
          {" "}
          <button type="button" className="secondary-action" onClick={() => setAppearanceRetry((version) => version + 1)}>
            {boardText("Retry connection", "נסו להתחבר שוב", "إعادة محاولة الاتصال", "Повторить подключение")}
          </button>
        </p> : null}
        <div key={`${device.restaurantId}/${device.branchId}/${device.mode}/${device.stationId}/${resync}`} ref={(element) => { if (element) element.inert = blocked; }}>
        {!blocked && device.mode !== "RUNNERS" && <ServiceQueue {...scope} locale={boardLocale} />}
        {device.mode === "KITCHEN" || device.mode === "BAR" ? (
          <KitchenBoard {...scope} locale={stationLocale} canCook mode={device.mode === "BAR" ? "bar" : "kitchen"} stationId={device.stationId || undefined} deviceTimers={timers} onChime={chime} onLocaleChange={changeStationLocale} announceConnection={!blocked} stationTitle={stationTitle || undefined} />
        ) : device.mode === "RUNNERS" ? (
          <RunnersBoard {...scope} he={boardLocale === "he"} locale={boardLocale} deviceTimers={timers} onChime={chime} announceConnection={!blocked} />
        ) : (
          <SeatingBoard {...scope} profile={{ ...scope, uid: "", role: "HOSTESS", displayName: "", email: "", active: true, restaurantIds: [] }}
            locale={boardLocale} dir={boardDir} labels={platformLabels(boardLocale)} tokenTables={[]} />
        )}
        </div>
      </div>
    </NavigationGuardProvider>
  );
}

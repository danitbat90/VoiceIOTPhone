import { StationConsole } from "./StationConsole";
import { getUserProfile, type UserProfile } from "@voice-iot-waiter/firebase-data";
import { LanguageSwitcher, ThemeToggle, useI18n } from "@voice-iot-waiter/i18n";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { useEffect, useRef, useState } from "react";
import { ControlDashboard } from "./ControlDashboard";
import { InviteAccept, inviteTokenFromHash } from "./InviteAccept";
import { KitchenBoard } from "./KitchenBoard";
import { getDb, getFirebaseAuth, initFirebase, sendResetEmail } from "./firebase";
import { ManagerQueue } from "./ManagerQueue";
import { ManagerPushSettings } from "./ManagerPushSettings";
import { disableManagerPush, reconcileManagerPushScope, managerPushInitialTab, managerPushInitialSession } from "./managerPushClient";
import { NavigationGuardProvider, useRequestNavigation } from "./navigationGuard";
import { platformLabels } from "./platformLabels";
import { routeForProfile } from "./profileRouting";

function roleLabel(role: string, locale: string): string {
  const labels: Record<string, { he: string; en: string; ru: string; ar: string }> = {
    PLATFORM_ADMIN: { he: "מנהל פלטפורמה", en: "Platform admin", ru: "Администратор платформы", ar: "مسؤول المنصة" },
    RESTAURANT_OWNER: { he: "בעל המסעדה", en: "Restaurant owner", ru: "Владелец ресторана", ar: "صاحب المطعم" },
    SHIFT_MANAGER: { he: "מנהל משמרת", en: "Shift manager", ru: "Менеджер смены", ar: "مدير الوردية" },
  };
  const row = labels[role];
  if (!row) return role.replaceAll("_", " ");
  if (locale === "he") return row.he;
  if (locale === "ru") return row.ru;
  if (locale === "ar") return row.ar;
  return row.en;
}

function GuardedSignOut({ label }: { label: string }) {
  const requestNavigation = useRequestNavigation();
  return (
    <button className="signout" type="button" onClick={() => requestNavigation(() => { void disableManagerPush().finally(() => signOut(getFirebaseAuth())); })}>
      {label}
    </button>
  );
}

export function App() {
  return /^#station(?:=|$)/.test(window.location.hash) ? <StationConsole /> : <PersonalApp />;
}

function PersonalApp() {
  const { t, locale } = useI18n();
  const labels = platformLabels(locale);
  const tRef = useRef(t);
  tRef.current = t;
  const [booting, setBooting] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [liveQueue, setLiveQueue] = useState<{ restaurantId: string; branchId: string; tab?: "kitchen" } | null>(null);
  const [stationMode, setStationMode] = useState<"kitchen" | "bar">("kitchen");

  useEffect(() => {
    setLoginError(null);
    setLoginNotice(null);
  }, [locale]);

  useEffect(() => {
    initFirebase();
    let cancelled = false;
    let authGeneration = 0;
    const stopAuth = onAuthStateChanged(getFirebaseAuth(), async (user) => {
      const generation = ++authGeneration;
      if (!user) {
        if (cancelled || generation !== authGeneration) return;
        void reconcileManagerPushScope();
        setProfile(null);
        setLiveQueue(null);
        setBooting(false);
        return;
      }
      try {
        const loaded = await getUserProfile(getDb(), user.uid);
        if (cancelled || generation !== authGeneration) return;
        if (!loaded || !loaded.active) {
          setLoginError(tRef.current.manager.inactiveProfile);
          await disableManagerPush();
          await signOut(getFirebaseAuth());
          return;
        }
        const route = routeForProfile(loaded);
        if (route.kind === "INVALID") {
          setProfile(null);
          setLiveQueue(null);
          setLoginError(route.reason === "This access is missing its restaurant or branch assignment."
            ? tRef.current.manager.missingAssignment
            : tRef.current.manager.unsupportedRole);
          await disableManagerPush();
          await signOut(getFirebaseAuth());
          return;
        }
        if (cancelled || generation !== authGeneration) return;
        void reconcileManagerPushScope(route.kind === "SHIFT_QUEUE" ? { uid: user.uid, restaurantId: route.restaurantId, branchId: route.branchId } : undefined);
        setProfile(loaded);
        setLiveQueue(
          route.kind === "SHIFT_QUEUE"
            ? { restaurantId: route.restaurantId, branchId: route.branchId }
            : null,
        );
      } catch (error) {
        if (cancelled || generation !== authGeneration) return;
        setLoginError(tRef.current.manager.profileFailed);
        await disableManagerPush();
          await signOut(getFirebaseAuth());
      } finally {
        if (!cancelled && generation === authGeneration) setBooting(false);
      }
    });
    return () => {
      cancelled = true;
      authGeneration += 1;
      stopAuth();
    };
  }, []);

  const [inviteToken, setInviteToken] = useState(() => inviteTokenFromHash());
  useEffect(() => {
    const syncInvite = () => setInviteToken(inviteTokenFromHash());
    window.addEventListener("hashchange", syncInvite);
    return () => window.removeEventListener("hashchange", syncInvite);
  }, []);

  async function login(event: React.FormEvent) {
    event.preventDefault();
    setLoginError(null);
    setLoginNotice(null);
    setLoggingIn(true);
    try {
      await signInWithEmailAndPassword(getFirebaseAuth(), email.trim().toLowerCase(), password);
    } catch (error) {
      setLoginError(t.manager.signInFailed);
    } finally {
      setLoggingIn(false);
    }
  }

  async function resetPassword() {
    if (!email.trim()) {
      setLoginError(t.manager.enterEmailFirst);
      return;
    }
    try {
      await sendResetEmail(email);
      setLoginNotice(labels.resetSent);
      setLoginError(null);
    } catch (error) {
      setLoginError(t.manager.resetFailed);
    }
  }

  if (booting) {
    return <div className="login-screen"><p className="brand">{t.brand}</p><p className="sub">{t.manager.connecting}</p></div>;
  }

  if (inviteToken) {
    return <InviteAccept token={inviteToken} />;
  }

  if (!profile) {
    return (
      <div className="login-screen">
        <div className="login-toolbar"><ThemeToggle /><LanguageSwitcher /></div>
        <form className="login" onSubmit={login}>
          <p className="brand">{t.brand}</p>
          <h1>{t.manager.welcome}</h1>
          <p className="sub">{t.manager.signInSub}</p>
          <label htmlFor="email">{t.manager.email}</label>
          <input id="email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
          <label htmlFor="password">{t.manager.password}</label>
          <input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
          {loginError && <p className="login-error" role="alert">{loginError}</p>}
          {loginNotice && <p className="login-notice" role="status">{loginNotice}</p>}
          <button type="submit" disabled={loggingIn}>{loggingIn ? t.manager.signingIn : t.manager.startShift}</button>
          <button className="text-button" type="button" onClick={() => void resetPassword()}>{labels.resetPassword}</button>
        </form>
      </div>
    );
  }

  const profileRoute = routeForProfile(profile);
  if (profileRoute.kind === "SHIFT_QUEUE" && window.location.pathname.includes("/kds")) {
    return (
      <NavigationGuardProvider>
        <div className="app">
          <header className="platform-topbar">
            <div><h1 className="brand">{t.brand}</h1><p className="greeting">{profile.displayName}</p></div>
            <div className="topbar-actions"><ThemeToggle /><LanguageSwitcher /><GuardedSignOut label={labels.logout} /></div>
          </header>
          <KitchenBoard restaurantId={profileRoute.restaurantId} branchId={profileRoute.branchId} locale={locale} canCook mode={stationMode} onModeChange={setStationMode} />
        </div>
      </NavigationGuardProvider>
    );
  }
  if (profileRoute.kind === "INVALID") {
    return (
      <div className="login-screen">
        <p className="brand">{t.brand}</p>
        <p className="login-error" role="alert">{profileRoute.reason}</p>
        <button type="button" onClick={() => void signOut(getFirebaseAuth())}>{labels.logout}</button>
      </div>
    );
  }
  const isManager = profileRoute.kind === "SHIFT_QUEUE";
  return (
    <NavigationGuardProvider>
      <div className={isManager ? "app" : "platform-app"}>
        <header className="platform-topbar">
          <div><h1 className="brand">{t.brand}</h1><p className="greeting">{profile.displayName} · {roleLabel(profile.role, locale)}</p></div>
          <div className="topbar-actions"><ThemeToggle /><LanguageSwitcher /><GuardedSignOut label={labels.logout} /></div>
        </header>
        {profileRoute.kind === "SHIFT_QUEUE" ? (
          <>
            <ManagerPushSettings uid={profile.uid} restaurantId={profileRoute.restaurantId} branchId={profileRoute.branchId} locale={locale} />
            <ManagerQueue profile={profile} restaurantId={profileRoute.restaurantId} branchId={profileRoute.branchId} initialTab={managerPushInitialTab(window.location.search)} initialSessionId={managerPushInitialSession(window.location.search)} />
          </>
        ) : liveQueue ? (
          <ManagerQueue
            profile={profile}
            restaurantId={liveQueue.restaurantId}
            branchId={liveQueue.branchId}
            initialTab={liveQueue.tab}
            onBack={() => setLiveQueue(null)}
          />
        ) : (
          <ControlDashboard
            profile={profile}
            onOpenBranch={setLiveQueue}
          />
        )}
      </div>
    </NavigationGuardProvider>
  );
}

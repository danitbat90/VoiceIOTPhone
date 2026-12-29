import { StationConsole } from "./StationConsole";
import { getRestaurantProfile, getUserProfile, staffProfileContexts, subscribeUserProfile, type UserProfile } from "@voice-iot-waiter/firebase-data";
import { LanguageSwitcher, ThemeToggle, useI18n } from "@voice-iot-waiter/i18n";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ControlDashboard } from "./ControlDashboard";
import { InviteAccept, inviteTokenFromHash } from "./InviteAccept";
import { KitchenBoard } from "./KitchenBoard";
import { getDb, getFirebaseAuth, initFirebase, sendResetEmail } from "./firebase";
import { ManagerQueue } from "./ManagerQueue";
import { ManagerPushSettings } from "./ManagerPushSettings";
import { disableManagerPush, managerPushLocalEnabled, reconcileManagerPushScope, managerPushInitialTab, managerPushInitialSession } from "./managerPushClient";
import { NavigationGuardProvider, retainControlledValue, useRequestNavigation } from "./navigationGuard";
import { platformLabels } from "./platformLabels";
import { profileAccessKey, profileContextKey as contextKey, profileCoversRestaurant, refreshedProfileContext, routeForProfile } from "./profileRouting";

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

type LiveQueue = { restaurantId: string; branchId: string; tab?: "kitchen" };

function accountContexts(account: UserProfile | null): UserProfile[] {
  if (!account?.active) return [];
  const contexts = account.memberships ? staffProfileContexts(account) : [account];
  return contexts.filter((context) => context.active && routeForProfile(context).kind !== "INVALID");
}

function pushScope(profile: UserProfile) {
  const route = routeForProfile(profile);
  return route.kind === "SHIFT_QUEUE" ? { uid: profile.uid, restaurantId: route.restaurantId, branchId: route.branchId } : undefined;
}

function queueFor(profile: UserProfile): LiveQueue | null {
  const route = routeForProfile(profile);
  return route.kind === "SHIFT_QUEUE" ? { restaurantId: route.restaurantId, branchId: route.branchId } : null;
}

const accessCopy: Record<string, { title: string; body: string; retry: string; retrying: string }> = {
  he: { title: "לא ניתן לאמת את ההרשאות", body: "המסך מושהה עד שההרשאות יאומתו מחדש. בדקו את החיבור ונסו שוב.", retry: "ניסיון חוזר", retrying: "מאמתים הרשאות…" },
  en: { title: "Your access could not be verified", body: "The console is paused until your access is verified again. Check your connection and try again.", retry: "Try again", retrying: "Verifying access…" },
  ru: { title: "Не удалось проверить доступ", body: "Консоль приостановлена до повторной проверки доступа. Проверьте подключение и попробуйте снова.", retry: "Повторить", retrying: "Проверяем доступ…" },
  ar: { title: "تعذر التحقق من صلاحياتك", body: "تم إيقاف لوحة التحكم مؤقتاً حتى يتم التحقق من صلاحياتك مجدداً. تحقق من الاتصال وحاول مرة أخرى.", retry: "إعادة المحاولة", retrying: "جارٍ التحقق من الصلاحيات…" },
};

function MembershipSwitcher({ contexts, current, onSelect }: {
  contexts: UserProfile[];
  current: UserProfile;
  onSelect: (profile: UserProfile) => void;
}) {
  const { locale } = useI18n();
  const labels = platformLabels(locale);
  const requestNavigation = useRequestNavigation();
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const ids = contexts.flatMap((context) => context.role === "SHIFT_MANAGER" && context.restaurantId ? [context.restaurantId] : []);
    void Promise.all(ids.map(async (id) => {
      const restaurant = await getRestaurantProfile(getDb(), id).catch(() => null);
      return [id, restaurant?.name ?? ""] as const;
    })).then((rows) => {
      if (!cancelled) setNames(Object.fromEntries(rows));
    });
    return () => { cancelled = true; };
  }, [contexts]);

  if (contexts.length < 2) return null;
  return (
    <select
      className="membership-switcher"
      aria-label={labels.restaurants}
      value={contextKey(current)}
      onChange={(event) => retainControlledValue(event.currentTarget, contextKey(current), requestNavigation, (key) => {
        const next = contexts.find((context) => contextKey(context) === key);
        if (next) onSelect(next);
      })}
    >
      {contexts.map((context, index) => (
        <option key={contextKey(context)} value={contextKey(context)}>
          {context.role === "SHIFT_MANAGER"
            ? `${names[context.restaurantId ?? ""] || `${labels.restaurants} ${index + 1}`} · ${labels.manager}`
            : labels.ownerTitle}
        </option>
      ))}
    </select>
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
  const [contexts, setContexts] = useState<UserProfile[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [liveQueue, setLiveQueueState] = useState<LiveQueue | null>(null);
  const [stationMode, setStationMode] = useState<"kitchen" | "bar">("kitchen");
  const [watchedUid, setWatchedUid] = useState<string | null>(null);
  const [accessState, setAccessState] = useState<"ok" | "failed" | "retrying">("ok");
  const [listenerAttempt, setListenerAttempt] = useState(0);
  const [restoreRestaurant, setRestoreRestaurant] = useState<string | undefined>(undefined);
  // Listener callbacks read these refs so they always act on the latest session.
  const sessionRef = useRef<{ profile: UserProfile; contexts: UserProfile[] } | null>(null);
  const endingRef = useRef(false);
  const queueRef = useRef<LiveQueue | null>(null);
  const selectedRestaurantRef = useRef<string | null>(null);
  const droppedRestaurantRef = useRef<{ id: string; at: number } | null>(null);

  const setLiveQueue = useCallback((next: LiveQueue | null) => {
    queueRef.current = next;
    setLiveQueueState(next);
  }, []);
  const selectRestaurant = useCallback((restaurantId: string, dropped?: string) => {
    selectedRestaurantRef.current = restaurantId || null;
    // The restaurant feed can lose access before the profile update arrives.
    droppedRestaurantRef.current = dropped ? { id: dropped, at: Date.now() } : null;
  }, []);
  const showSession = useCallback((next: UserProfile, available: UserProfile[], switchable: boolean) => {
    sessionRef.current = { profile: next, contexts: available };
    setContexts(switchable ? available : []);
    setProfile(next);
  }, []);
  const clearSession = useCallback(() => {
    sessionRef.current = null;
    selectedRestaurantRef.current = null;
    droppedRestaurantRef.current = null;
    setWatchedUid(null);
    setAccessState("ok");
    setListenerAttempt(0);
    setRestoreRestaurant(undefined);
    setProfile(null);
    setContexts([]);
    setLiveQueue(null);
  }, [setLiveQueue]);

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
      endingRef.current = false;
      if (!user) {
        if (cancelled || generation !== authGeneration) return;
        void reconcileManagerPushScope();
        clearSession();
        setBooting(false);
        return;
      }
      if (sessionRef.current && sessionRef.current.profile.uid !== user.uid) clearSession();
      try {
        const account = await getUserProfile(getDb(), user.uid);
        if (cancelled || generation !== authGeneration) return;
        const available = account?.memberships ? staffProfileContexts(account) : [];
        const loaded = available.find((context) => context.role === "SHIFT_MANAGER" && context.restaurantId && context.branchId
          && managerPushLocalEnabled({ uid: user.uid, restaurantId: context.restaurantId, branchId: context.branchId }))
          ?? available[0]
          ?? account;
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
        // The initial read may come from cache. Staff screens and push scope
        // must wait for a server-confirmed profile from the live listener.
        const watchStaff = loaded.role !== "PLATFORM_ADMIN";
        setAccessState(watchStaff ? "retrying" : "ok");
        if (!watchStaff) void reconcileManagerPushScope();
        showSession(loaded, account?.memberships ? available : [loaded], Boolean(account?.memberships));
        setLiveQueue(queueFor(loaded));
        setWatchedUid(watchStaff ? user.uid : null);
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
  }, [clearSession, setLiveQueue, showSession]);

  useEffect(() => {
    if (!watchedUid) return;
    let stopped = false;
    let retryTimer: number | undefined;
    let confirmed = false;
    let stop: () => void = () => undefined;
    const retry = () => {
      setAccessState("retrying");
      setListenerAttempt((attempt) => attempt + 1);
    };
    const fail = () => {
      if (stopped) return;
      stopped = true;
      stop();
      setAccessState("failed");
      retryTimer = window.setTimeout(retry, Math.min(30_000, 2_000 * 2 ** Math.min(listenerAttempt, 4)));
      window.addEventListener("online", retry, { once: true });
    };
    const endSession = (message: string) => {
      if (endingRef.current) return;
      endingRef.current = true;
      stopped = true;
      stop();
      clearSession();
      setBooting(true);
      setLoginError(message);
      void disableManagerPush().catch(() => false)
        .then(() => (getFirebaseAuth().currentUser?.uid === watchedUid ? signOut(getFirebaseAuth()) : undefined))
        .catch(() => undefined)
        .finally(() => setBooting(false));
    };
    const apply = (account: UserProfile | null) => {
      const session = sessionRef.current;
      if (stopped || !session || session.profile.uid !== watchedUid) return;
      window.clearTimeout(retryTimer);
      const available = accountContexts(account);
      const queue = queueRef.current;
      const dropped = droppedRestaurantRef.current;
      const lost = dropped && Date.now() - dropped.at < 15_000
        && !available.some((context) => context.role === "RESTAURANT_OWNER" && profileCoversRestaurant(context, dropped.id))
        ? dropped.id : null;
      const selected = session.profile.role === "SHIFT_MANAGER"
        ? session.profile.restaurantId
        : queue?.restaurantId ?? lost ?? selectedRestaurantRef.current
          ?? (session.profile.restaurantIds.length === 1 ? session.profile.restaurantIds[0] : null);
      const next = refreshedProfileContext(available, session.profile, selected);
      if (!next) {
        const route = account?.active ? routeForProfile(account) : null;
        endSession(route?.kind === "INVALID"
          ? (route.reason === "This access is missing its restaurant or branch assignment."
            ? tRef.current.manager.missingAssignment
            : tRef.current.manager.unsupportedRole)
          : tRef.current.manager.inactiveProfile);
        return;
      }
      setAccessState("ok");
      const switchable = Boolean(account?.memberships);
      const unchanged = JSON.stringify(next) === JSON.stringify(session.profile);
      const accessChanged = profileAccessKey(next) !== profileAccessKey(session.profile);
      if (!confirmed || accessChanged) {
        void reconcileManagerPushScope(pushScope(next)).catch(() => undefined);
      }
      confirmed = true;
      if (unchanged && JSON.stringify(available) === JSON.stringify(session.contexts)) return;
      if (accessChanged) {
        const keepQueue = next.role === "RESTAURANT_OWNER" && session.profile.role === "RESTAURANT_OWNER"
          && queue && profileCoversRestaurant(next, queue.restaurantId);
        setLiveQueue(keepQueue ? queue : queueFor(next));
        const restored = next.role === "RESTAURANT_OWNER" && selected && profileCoversRestaurant(next, selected) ? selected : null;
        selectedRestaurantRef.current = restored;
        droppedRestaurantRef.current = null;
        setRestoreRestaurant(restored ?? undefined);
      }
      showSession(unchanged ? session.profile : next, available, switchable);
    };
    // A listener that gives no server answer must not leave the screen paused indefinitely.
    retryTimer = window.setTimeout(fail, 15_000);
    try {
      stop = subscribeUserProfile(getDb(), watchedUid, apply, fail);
      if (stopped) stop();
    } catch {
      fail();
    }
    return () => {
      stopped = true;
      stop();
      window.clearTimeout(retryTimer);
      window.removeEventListener("online", retry);
    };
  }, [clearSession, listenerAttempt, setLiveQueue, showSession, watchedUid]);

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

  if (accessState !== "ok") {
    const copy = accessCopy[locale] ?? accessCopy.en;
    return (
      <div className="login-screen">
        <div className="login-toolbar"><ThemeToggle /><LanguageSwitcher /></div>
        <div className="login">
          <p className="brand">{t.brand}</p>
          <h1>{copy.title}</h1>
          <p className="login-error" role="alert">{copy.body}</p>
          <button type="button" disabled={accessState === "retrying"} onClick={() => {
            setAccessState("retrying");
            setListenerAttempt((attempt) => attempt + 1);
          }}>{accessState === "retrying" ? copy.retrying : copy.retry}</button>
          <button className="text-button" type="button" onClick={() => {
            clearSession();
            setBooting(true);
            void disableManagerPush().catch(() => false).finally(() => signOut(getFirebaseAuth()).finally(() => setBooting(false)));
          }}>{labels.logout}</button>
        </div>
      </div>
    );
  }

  const profileRoute = routeForProfile(profile);
  const accessKey = profile.role === "PLATFORM_ADMIN" ? undefined : profileAccessKey(profile);
  const selectContext = (requested: UserProfile) => {
    const session = sessionRef.current;
    const next = session?.contexts.find((context) => contextKey(context) === contextKey(requested));
    if (!session || !next || routeForProfile(next).kind === "INVALID") return;
    void reconcileManagerPushScope(pushScope(next));
    selectedRestaurantRef.current = null;
    droppedRestaurantRef.current = null;
    setRestoreRestaurant(undefined);
    showSession(next, session.contexts, true);
    setLiveQueue(queueFor(next));
  };
  const switcher = contexts.length > 1
    ? <MembershipSwitcher contexts={contexts} current={profile} onSelect={selectContext} />
    : null;
  if (profileRoute.kind === "SHIFT_QUEUE" && window.location.pathname.includes("/kds")) {
    return (
      <NavigationGuardProvider key={accessKey}>
        <div className="app">
          <header className="platform-topbar">
            <div><h1 className="brand">{t.brand}</h1><p className="greeting">{profile.displayName}</p></div>
            <div className="topbar-actions">{switcher}<ThemeToggle /><LanguageSwitcher /><GuardedSignOut label={labels.logout} /></div>
          </header>
          <KitchenBoard key={switcher ? contextKey(profile) : undefined} restaurantId={profileRoute.restaurantId} branchId={profileRoute.branchId} locale={locale} canCook mode={stationMode} onModeChange={setStationMode} />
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
    <NavigationGuardProvider key={accessKey}>
      <div className={isManager ? "app" : "platform-app"}>
        <header className="platform-topbar">
          <div><h1 className="brand">{t.brand}</h1><p className="greeting">{profile.displayName} · {roleLabel(profile.role, locale)}</p></div>
          <div className="topbar-actions">{switcher}<ThemeToggle /><LanguageSwitcher /><GuardedSignOut label={labels.logout} /></div>
        </header>
        {profileRoute.kind === "SHIFT_QUEUE" ? (
          <Fragment key={switcher ? contextKey(profile) : undefined}>
            <ManagerPushSettings uid={profile.uid} restaurantId={profileRoute.restaurantId} branchId={profileRoute.branchId} locale={locale} />
            <ManagerQueue profile={profile} restaurantId={profileRoute.restaurantId} branchId={profileRoute.branchId} initialTab={managerPushInitialTab(window.location.search)} initialSessionId={managerPushInitialSession(window.location.search)} />
          </Fragment>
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
            onOpenBranch={(target) => {
              setRestoreRestaurant(undefined);
              setLiveQueue(target);
            }}
            onSelectRestaurant={selectRestaurant}
            initialRestaurantId={restoreRestaurant}
          />
        )}
      </div>
    </NavigationGuardProvider>
  );
}

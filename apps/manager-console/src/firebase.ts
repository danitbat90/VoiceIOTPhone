import {
  firebaseEmulatorAuthUrl,
  firebaseEmulatorPorts,
  resolveFirebaseEmulatorHost,
  securePageEmulatorEndpoints,
} from "@voice-iot-waiter/firebase-data/emulatorHost";
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { getAnalytics, isSupported, type Analytics } from "firebase/analytics";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import {
  createUserWithEmailAndPassword,
  connectAuthEmulator,
  deleteUser,
  getAuth,
  inMemoryPersistence,
  sendPasswordResetEmail,
  setPersistence,
  type Auth,
} from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, initializeFirestore, type Firestore } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, type Functions } from "firebase/functions";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

/** Local Vite only — never true in production builds (`import.meta.env.DEV` is false). */
function shouldUseFirebaseEmulators(): boolean {
  return import.meta.env.DEV && import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true";
}

function emulatorHost(): string {
  return resolveFirebaseEmulatorHost({
    pageHostname: typeof window === "undefined" ? null : window.location.hostname,
    configuredHost: import.meta.env.VITE_FIREBASE_EMULATOR_HOST,
  });
}

// Named app so Auth state does not collide with the device simulator on the same origin.
const APP_NAME = "voice-iot-platform";

let app: FirebaseApp | null = null;
let analytics: Analytics | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let functions: Functions | null = null;

export function initFirebase(): FirebaseApp {
  if (!firebaseConfig.apiKey || !firebaseConfig.projectId || !firebaseConfig.appId) {
    throw new Error("Firebase config missing. Set VITE_FIREBASE_* in .env");
  }
  if (!app) {
    app = initializeApp(firebaseConfig, APP_NAME);
    if (!shouldUseFirebaseEmulators()) {
      const appCheckSiteKey = String(import.meta.env.VITE_APP_CHECK_RECAPTCHA_ENTERPRISE_SITE_KEY ?? "").trim();
      if (!appCheckSiteKey) {
        throw new Error("App Check config missing. Set VITE_APP_CHECK_RECAPTCHA_ENTERPRISE_SITE_KEY for production.");
      }
      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    }
    auth = getAuth(app);
    const secure = typeof window === "undefined" ? null : securePageEmulatorEndpoints(window.location.origin);
    db = secure
      ? initializeFirestore(app, { experimentalForceLongPolling: true })
      : getFirestore(app);
    functions = getFunctions(app, "europe-west1");

    if (shouldUseFirebaseEmulators()) {
      const host = emulatorHost();
      if (secure) {
        const page = new URL(secure.authUrl);
        connectAuthEmulator(auth, secure.authUrl, { disableWarnings: true });
        connectFirestoreEmulator(db, page.hostname, Number(page.port));
        const firestoreInternal = db as Firestore & {
          _getSettings: () => Record<string, unknown>;
          _setSettings: (settings: Record<string, unknown>) => void;
        };
        firestoreInternal._setSettings({
          ...firestoreInternal._getSettings(),
          host: page.host,
          ssl: true,
        });
        connectFunctionsEmulator(functions, host, firebaseEmulatorPorts.functions);
        (functions as Functions & { emulatorOrigin: string }).emulatorOrigin = secure.functionsOrigin;
        console.info(`[firebase] Using the secure page origin for local emulators at ${secure.authUrl}`);
      } else {
        connectAuthEmulator(auth, firebaseEmulatorAuthUrl(host), { disableWarnings: true });
        connectFirestoreEmulator(db, host, firebaseEmulatorPorts.firestore);
        connectFunctionsEmulator(functions, host, firebaseEmulatorPorts.functions);
        console.info(`[firebase] Using Auth + Firestore + Functions emulators at ${host} (:9099 / :8080 / :5001)`);
      }
    } else {
      void isSupported().then((ok) => {
        if (ok && app) analytics = getAnalytics(app);
      });
    }
  }
  return app;
}

export function getFirebaseAuth(): Auth {
  initFirebase();
  return auth!;
}

export function getDb(): Firestore {
  initFirebase();
  return db!;
}

export function getFirebaseFunctions(): Functions {
  initFirebase();
  return functions!;
}

export function getFirebaseAnalytics(): Analytics | null {
  return analytics;
}

export async function provisionAuthUser(
  email: string,
  temporaryPassword: string,
): Promise<{
  uid: string;
  rollback: () => Promise<void>;
  complete: () => Promise<void>;
}> {
  const secondary = initializeApp(firebaseConfig, `provision-${crypto.randomUUID()}`);
  if (!shouldUseFirebaseEmulators()) {
    const appCheckSiteKey = String(import.meta.env.VITE_APP_CHECK_RECAPTCHA_ENTERPRISE_SITE_KEY ?? "").trim();
    if (!appCheckSiteKey) {
      await deleteApp(secondary);
      throw new Error("App Check config missing. Set VITE_APP_CHECK_RECAPTCHA_ENTERPRISE_SITE_KEY for production.");
    }
    initializeAppCheck(secondary, {
      provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }
  const secondaryAuth = getAuth(secondary);
  if (shouldUseFirebaseEmulators()) {
    const secure = typeof window === "undefined" ? null : securePageEmulatorEndpoints(window.location.origin);
    connectAuthEmulator(secondaryAuth, secure?.authUrl ?? firebaseEmulatorAuthUrl(emulatorHost()), { disableWarnings: true });
  }
  try {
    await setPersistence(secondaryAuth, inMemoryPersistence);
    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      email.trim().toLowerCase(),
      temporaryPassword,
    );
    return {
      uid: credential.user.uid,
      rollback: async () => {
        await deleteUser(credential.user).catch(() => undefined);
        await deleteApp(secondary).catch(() => undefined);
      },
      complete: async () => {
        await deleteApp(secondary).catch(() => undefined);
      },
    };
  } catch (error) {
    await deleteApp(secondary).catch(() => undefined);
    throw error;
  }
}

export async function sendResetEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(getFirebaseAuth(), email.trim().toLowerCase());
}

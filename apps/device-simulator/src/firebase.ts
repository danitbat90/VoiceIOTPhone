import {
  firebaseEmulatorAuthUrl,
  firebaseEmulatorPorts,
  resolveFirebaseEmulatorHost,
} from "@voice-iot-waiter/firebase-data/emulatorHost";
import { initializeApp, type FirebaseApp } from "firebase/app";
import { getAnalytics, isSupported, type Analytics } from "firebase/analytics";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, type Functions } from "firebase/functions";
import { deviceFirebaseAppName } from "./deviceAuth";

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

function deviceIdFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("deviceId");
}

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
    // One named app per deviceId so two simulator tabs do not share one
    // anonymous Auth UID or broadcast token-refresh events across tables.
    app = initializeApp(firebaseConfig, deviceFirebaseAppName(deviceIdFromLocation()));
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
    db = getFirestore(app);
    functions = getFunctions(app, "europe-west1");

    if (shouldUseFirebaseEmulators()) {
      const host = emulatorHost();
      connectAuthEmulator(auth, firebaseEmulatorAuthUrl(host), { disableWarnings: true });
      connectFirestoreEmulator(db, host, firebaseEmulatorPorts.firestore);
      connectFunctionsEmulator(functions, host, firebaseEmulatorPorts.functions);
      console.info(`[firebase] Using Auth + Firestore + Functions emulators at ${host} (:9099 / :8080 / :5001)`);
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

export function getFirebaseAnalytics(): Analytics | null {
  return analytics;
}

export function getFirebaseFunctions(): Functions {
  initFirebase();
  return functions!;
}

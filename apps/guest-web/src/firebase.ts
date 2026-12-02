import {
  firebaseEmulatorAuthUrl,
  firebaseEmulatorPorts,
  resolveFirebaseEmulatorHost,
  securePageEmulatorEndpoints,
} from "@voice-iot-waiter/firebase-data/emulatorHost";
import { initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAnalytics, isSupported, type Analytics } from "firebase/analytics";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFunctionsEmulator, getFunctions, type Functions } from "firebase/functions";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";
import { guestAnalyticsConfig } from "./analyticsPrivacy";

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

const APP_NAME = "voice-iot-guest";

let app: FirebaseApp | null = null;
let analytics: Analytics | null = null;
let auth: Auth | null = null;
let functions: Functions | null = null;
let firestore: Firestore | null = null;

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
    functions = getFunctions(app, "europe-west1");
    firestore = getFirestore(app);

    if (shouldUseFirebaseEmulators()) {
      const host = emulatorHost();
      const secure = typeof window === "undefined" ? null : securePageEmulatorEndpoints(window.location.origin);
      if (secure) {
        connectAuthEmulator(auth, secure.authUrl, { disableWarnings: true });
        connectFunctionsEmulator(functions, host, firebaseEmulatorPorts.functions);
        connectFirestoreEmulator(firestore, host, firebaseEmulatorPorts.firestore);
        (functions as Functions & { emulatorOrigin: string }).emulatorOrigin = secure.functionsOrigin;
      } else {
        connectAuthEmulator(auth, firebaseEmulatorAuthUrl(host), { disableWarnings: true });
        connectFunctionsEmulator(functions, host, firebaseEmulatorPorts.functions);
        connectFirestoreEmulator(firestore, host, firebaseEmulatorPorts.firestore);
      }
    } else {
      void isSupported().then((ok) => {
        if (!ok || !app) return;
        try {
          analytics = initializeAnalytics(app, {
            config: guestAnalyticsConfig({
              pageHref: window.location.href,
              referrer: document.referrer,
            }),
          });
        } catch {
          analytics = null;
        }
      });
    }
  }
  return app;
}

export function getFirebaseAuth(): Auth {
  initFirebase();
  return auth!;
}

export function getFirebaseFunctions(): Functions {
  initFirebase();
  return functions!;
}

export function getFirebaseFirestore(): Firestore {
  initFirebase();
  return firestore!;
}

export function getFirebaseAnalytics(): Analytics | null {
  return analytics;
}

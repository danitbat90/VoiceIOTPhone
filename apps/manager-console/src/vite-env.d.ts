/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_FIREBASE_MEASUREMENT_ID?: string;
  readonly VITE_APP_CHECK_RECAPTCHA_ENTERPRISE_SITE_KEY?: string;
  /** When "true" in Vite dev, connect to local Firestore + Functions emulators. Never set in hosting builds. */
  readonly VITE_USE_FIREBASE_EMULATORS?: string;
  /**
   * Optional private emulator host. A LAN page address wins over this value.
   * Leave unset so localhost stays on loopback and a phone uses the PC LAN address.
   */
  readonly VITE_FIREBASE_EMULATOR_HOST?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

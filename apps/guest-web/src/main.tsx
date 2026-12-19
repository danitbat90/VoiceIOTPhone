import { I18nProvider, preferredGuestLocale, ThemeProvider } from "@voice-iot-waiter/i18n";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { initFirebase } from "./firebase";
import "./styles.css";

initFirebase();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider fallbackLocale={preferredGuestLocale([navigator.language, ...navigator.languages])}>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
);

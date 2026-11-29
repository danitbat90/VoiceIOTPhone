import React from "react";
import ReactDOM from "react-dom/client";
import { I18nProvider, ThemeProvider } from "@voice-iot-waiter/i18n";
import { App } from "./App";
import { initFirebase } from "./firebase";
import "./styles.css";

initFirebase();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <I18nProvider>
      <ThemeProvider palettes={false}>
        <App />
      </ThemeProvider>
    </I18nProvider>
  </React.StrictMode>,
);

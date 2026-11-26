import { MESSAGES, type Locale } from "@voice-iot-waiter/i18n";

export type ConnectionState = "connected" | "reconnecting" | "disconnected";

export function connectionLabel(state: ConnectionState, locale: Locale = "en"): string {
  const t = MESSAGES[locale].manager;
  switch (state) {
    case "connected":
      return t.live;
    case "reconnecting":
      return t.reconnecting;
    case "disconnected":
      return t.offline;
  }
}

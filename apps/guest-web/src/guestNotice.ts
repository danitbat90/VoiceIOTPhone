import type { useI18n } from "@voice-iot-waiter/i18n";
import type { GuestNotice } from "./entryFlow";

export function noticeText(notice: GuestNotice, t: ReturnType<typeof useI18n>["t"]): string {
  switch (notice) {
    case "invalid-token": return t.guest.invalidToken;
    case "revoked-token": return t.guest.revokedToken;
    case "disabled-token": return t.guest.disabledToken;
    case "ordering-disabled": return t.guest.orderingDisabled;
    case "table-unavailable": return t.guest.tableUnavailable;
    case "table-not-open": return t.guest.tableNotOpen;
    case "network": return t.guest.network;
    case "auth": return t.guest.authFailed;
    case "menu-failed": return t.guest.menuFailed;
    case "assistant-unavailable": return t.guest.assistantUnavailable;
    case "session-closed": return t.guest.sessionClosed;
    default: return t.guest.tableUnavailable;
  }
}

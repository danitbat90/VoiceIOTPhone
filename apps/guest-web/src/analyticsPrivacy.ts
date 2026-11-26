/** Placeholder sent to Analytics instead of `/g/<publicToken>`. */
export const REDACTED_GUEST_PATH = "/g/:publicToken";

const GUEST_TOKEN_PATH = /\/g\/[^/?#]+/g;

export interface GuestAnalyticsConfig {
  send_page_view: false;
  page_title: string;
  page_path: string;
  page_location: string;
  page_referrer: string;
  [key: string]: string | boolean | undefined;
}

function redactUrl(value: string): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    const path = url.pathname.replace(GUEST_TOKEN_PATH, REDACTED_GUEST_PATH);
    return `${url.origin}${path}`;
  } catch {
    return "";
  }
}

/**
 * Analytics config for the guest app. Automatic page views stay off.
 * Location fields use the redacted route so a table-entry token is not collected.
 */
export function guestAnalyticsConfig(input: { pageHref: string; referrer?: string }): GuestAnalyticsConfig {
  let origin = "";
  try {
    origin = new URL(input.pageHref).origin;
  } catch {
    origin = "";
  }
  return {
    send_page_view: false,
    page_title: "Menu",
    page_path: REDACTED_GUEST_PATH,
    page_location: origin ? `${origin}${REDACTED_GUEST_PATH}` : REDACTED_GUEST_PATH,
    page_referrer: redactUrl(input.referrer ?? ""),
  };
}

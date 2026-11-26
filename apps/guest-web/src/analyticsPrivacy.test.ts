import { describe, expect, it } from "vitest";
import { guestAnalyticsConfig, REDACTED_GUEST_PATH } from "./analyticsPrivacy";

const token = "a".repeat(43);

describe("guest analytics privacy", () => {
  it("does not put the table-entry token in page-view configuration", () => {
    const config = guestAnalyticsConfig({
      pageHref: `https://guest.example/g/${token}?table=4#menu`,
      referrer: `https://guest.example/g/${token}?from=nfc`,
    });

    expect(config.send_page_view).toBe(false);
    expect(config.page_path).toBe(REDACTED_GUEST_PATH);
    expect(config.page_location).toBe(`https://guest.example${REDACTED_GUEST_PATH}`);
    expect(config.page_referrer).toBe(`https://guest.example${REDACTED_GUEST_PATH}`);
    expect(JSON.stringify(config)).not.toContain(token);
    expect(JSON.stringify(config)).not.toContain("table=4");
    expect(JSON.stringify(config)).not.toContain("from=nfc");
  });

  it("drops an unreadable referrer instead of forwarding it", () => {
    const config = guestAnalyticsConfig({
      pageHref: "https://guest.example/manager/",
      referrer: token,
    });
    expect(config.page_referrer).toBe("");
    expect(JSON.stringify(config)).not.toContain(token);
  });
});

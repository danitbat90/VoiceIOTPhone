import { describe, expect, it } from "vitest";
import { connectionLabel } from "./connectionLabel";

describe("connectionLabel", () => {
  it("exposes reconnect indicator text", () => {
    expect(connectionLabel("reconnecting", "en")).toContain("Reconnecting");
    expect(connectionLabel("connected", "en")).toBe("Live");
    expect(connectionLabel("connected", "he")).toBe("חי");
    expect(connectionLabel("connected", "ru")).toBe("Онлайн");
  });
});

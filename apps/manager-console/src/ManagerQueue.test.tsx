import { describe, expect, it } from "vitest";
import { queueAlertLabel } from "./ManagerQueue";

describe("ManagerQueue labels", () => {
  it("shows Arabic queue alert labels instead of English fallbacks", () => {
    expect(queueAlertLabel("allergy", "ar")).toBe("حساسية");
    expect(queueAlertLabel("payment", "ar")).toBe("فشل الدفع");
    expect(queueAlertLabel("cash", "ar")).toBe("نقداً");
    expect(queueAlertLabel("allergy", "ar")).not.toBe("Allergy");
  });
});
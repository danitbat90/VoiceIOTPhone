import { describe, expect, it } from "vitest";
import { queueAlertLabel } from "./ManagerQueue";

describe("ManagerQueue labels", () => {
  it("shows Arabic queue alert labels instead of English fallbacks", () => {
    expect(queueAlertLabel("allergy", "ar")).toBe("حساسية");
    expect(queueAlertLabel("payment", "ar")).toBe("مشكلة في الدفع");
    expect(queueAlertLabel("failedPayment", "ar")).toBe("فشل الدفع");
    expect(queueAlertLabel("paymentReview", "ar")).toBe("الدفع قيد المراجعة");
    expect(queueAlertLabel("cash", "ar")).toBe("نقداً");
    expect(queueAlertLabel("allergy", "ar")).not.toBe("Allergy");
  });
});

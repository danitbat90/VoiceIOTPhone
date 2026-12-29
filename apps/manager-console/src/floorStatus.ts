export function statusLabel(status: string, locale: string): string {
  const labels: Record<string, [string, string, string, string]> = {
    SUBMITTED: ["נשלחה", "Sent", "Отправлен", "مُرسل"],
    PENDING: ["ממתינה", "Waiting", "Ожидание", "بانتظار"],
    HELD: ["מוחזקת", "Held", "Удержано", "معلّق"],
    IN_PROGRESS: ["בהכנה", "Preparing", "Готовится", "قيد التحضير"],
    READY: ["מוכנה", "Ready", "Готово", "جاهز"],
    SERVED: ["הוגשה", "Served", "Подано", "مُقدَّم"],
    CANCELLED: ["בוטלה", "Cancelled", "Отменено", "ملغى"],
    RESERVED: ["ממתינה לתשלום", "Awaiting payment", "Ожидает оплаты", "بانتظار الدفع"],
    PAID: ["שולמה", "Paid", "Оплачено", "مدفوع"],
    CASH: ["מזומן", "Cash", "Наличные", "نقداً"],
    PAYPLUS_CARD: ["אשראי PayPlus", "PayPlus card", "Карта PayPlus", "بطاقة PayPlus"],
    DEMO_CARD: ["כרטיס דמו", "Demo card", "Демо-карта", "بطاقة تجريبية"],
  };
  const row = labels[status];
  if (!row) return status;
  if (locale === "he") return row[0];
  if (locale === "ru") return row[2];
  if (locale === "ar") return row[3];
  return row[1];
}

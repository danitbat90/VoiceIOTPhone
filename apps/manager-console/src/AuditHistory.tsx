import { getAuditHistory, type AuditHistoryEntry, type AuditHistoryCursor } from "@voice-iot-waiter/firebase-data";
import { useCallback, useEffect, useRef, useState } from "react";
import { getDb } from "./firebase";

type Label = [string, string, string, string];
const fieldLabels: Record<string, Label> = {
  orderId: ["הזמנה", "Order", "Заказ", "الطلب"],
  taskId: ["משימה", "Task", "Задача", "المهمة"],
  tableId: ["שולחן", "Table", "Стол", "الطاولة"],
  sessionId: ["ביקור", "Visit", "Визит", "الزيارة"],
  lineId: ["שורת הזמנה", "Order line", "Строка заказа", "سطر الطلب"],
  uid: ["משתמש", "User", "Пользователь", "المستخدم"],
  inviteId: ["הזמנה לצוות", "Invitation", "Приглашение", "الدعوة"],
  email: ["דוא״ל", "Email", "Почта", "البريد الإلكتروني"],
  paymentId: ["תשלום", "Payment", "Оплата", "الدفع"],
  remakeId: ["הכנה חוזרת", "Remake", "Повторное приготовление", "إعادة التحضير"],
  role: ["תפקיד", "Role", "Роль", "الدور"],
  active: ["פעיל", "Active", "Активен", "نشط"],
  branchId: ["סניף", "Branch", "Филиал", "الفرع"],
  restaurantIds: ["מסעדות", "Restaurants", "Рестораны", "المطاعم"],
  quantity: ["כמות", "Quantity", "Количество", "الكمية"],
  notes: ["הערות", "Notes", "Примечания", "ملاحظات"],
  amountMinor: ["סכום", "Amount", "Сумма", "المبلغ"],
  status: ["מצב", "Status", "Статус", "الحالة"],
};
const stateLabels: Record<string, Label> = {
  PENDING: ["ממתין", "Pending", "Ожидает", "قيد الانتظار"],
  REJECTED: ["נדחה", "Rejected", "Отклонено", "مرفوض"],
  ACTIVE: ["פעיל", "Active", "Активен", "نشط"],
  DISABLED: ["מושבת", "Disabled", "Отключён", "معطّل"],
  REVOKED: ["בוטל לצמיתות", "Revoked", "Отозван", "ملغى نهائيًا"],
  READY: ["מוכן", "Ready", "Готово", "جاهز"],
  IN_PROGRESS: ["בטיפול", "In progress", "В работе", "قيد التنفيذ"],
  COMPLETED: ["הושלם", "Completed", "Завершено", "مكتمل"],
  CANCELLED: ["בוטל", "Cancelled", "Отменено", "ملغى"],
  PAID: ["שולם", "Paid", "Оплачено", "مدفوع"],
  RESERVED: ["שמור", "Reserved", "Зарезервировано", "محجوز"],
};

export function AuditHistory({
  restaurantId,
  branchId,
  locale,
}: {
  restaurantId: string;
  branchId?: string | null;
  locale: string;
}) {
  const [rows, setRows] = useState<AuditHistoryEntry[] | null>(null);
  const [cursor, setCursor] = useState<AuditHistoryCursor>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const tr = (he: string, en: string, ru: string, ar: string) => locale === "he" ? he : locale === "ru" ? ru : locale === "ar" ? ar : en;
  const title = tr("היסטוריית ביקורת", "Audit history", "История аудита", "سجل التدقيق");
  const roleLabel = (role: string) => {
    if (role === "PLATFORM_ADMIN") return tr("מנהל פלטפורמה", "Platform admin", "Администратор платформы", "مسؤول المنصة");
    if (role === "RESTAURANT_OWNER") return tr("בעל המסעדה", "Restaurant owner", "Владелец ресторана", "صاحب المطعم");
    if (role === "SHIFT_MANAGER") return tr("מנהל משמרת", "Shift manager", "Менеджер смены", "مدير الوردية");
    if (role === "GUEST") return tr("אורח", "Guest", "Гость", "ضيف");
    if (role === "STATION_DEVICE") return tr("מכשיר תחנה", "Station device", "Устройство станции", "جهاز المحطة");
    if (role === "HOSTESS") return tr("מארחת", "Host", "Хостес", "مضيف");
    if (role === "WAITER") return tr("מלצר", "Waiter", "Официант", "نادل");
    if (role === "KITCHEN_EMPLOYEE") return tr("עובד מטבח", "Kitchen staff", "Сотрудник кухни", "موظف المطبخ");
    const unknown = tr("תפקיד לא ידוע", "Unknown role", "Роль неизвестна", "دور غير معروف");
    return role ? `${unknown} (${role})` : unknown;
  };
  const fieldLabel = (key: string) => Object.hasOwn(fieldLabels, key)
    ? tr(...fieldLabels[key]) : `${tr("שדה נוסף", "Other field", "Другое поле", "حقل إضافي")} (${key})`;
  const affectedLabel = (entry: string) => {
    const separator = entry.indexOf(":");
    return separator < 0 ? entry : `${fieldLabel(entry.slice(0, separator))}: ${entry.slice(separator + 1)}`;
  };
  function formatValue(value: unknown, field = ""): string {
    if (value == null || value === "") return "";
    if (typeof value === "boolean") return value ? tr("כן", "Yes", "Да", "نعم") : tr("לא", "No", "Нет", "لا");
    if (Array.isArray(value)) return value.map((part) => formatValue(part, field)).join(", ");
    if (typeof value === "object") {
      return Object.entries(value).map(([key, part]) => `${fieldLabel(key)}: ${formatValue(part, key)}`).join(" · ");
    }
    if (field === "amountMinor" && typeof value === "number") return (value / 100).toLocaleString(locale, { minimumFractionDigits: 2 });
    if (field === "role") return roleLabel(String(value));
    if ((!field || field === "status") && typeof value === "string" && Object.hasOwn(stateLabels, value)) {
      return tr(...stateLabels[value]);
    }
    return String(value);
  }
  const actionLabel = (action: string) => {
    const labels: Record<string, [string, string, string, string]> = {
      TABLE_CLEARING_CORRECTED: ["פינוי קודם סומן כשגוי", "Previous clearing marked as mistaken", "Предыдущая уборка отмечена ошибочной", "تم تعليم التنظيف السابق كخطأ"],
      TABLE_CLEARING_UNDONE: ["ביטול פינוי שולחן", "Table clearing undone", "Уборка стола отменена", "تم التراجع عن تنظيف الطاولة"],
      TABLE_CLEARED: ["השולחן פונה", "Table cleared", "Стол убран", "تم تنظيف الطاولة"],
      TABLE_MOVED: ["השולחן הועבר", "Table moved", "Стол перемещён", "تم نقل الطاولة"],
      TABLE_SESSION_OPENED: ["ביקור בשולחן נפתח", "Table visit opened", "Визит за столом открыт", "تم فتح زيارة الطاولة"],
      TABLE_SESSION_CLOSED_NORMAL: ["ביקור בשולחן נסגר", "Table visit closed", "Визит за столом закрыт", "تم إغلاق زيارة الطاولة"],
      TABLE_SESSION_CLOSED_EXCEPTIONAL: ["ביקור בשולחן נסגר באופן חריג", "Table visit closed exceptionally", "Визит за столом закрыт исключительно", "أُغلقت زيارة الطاولة بشكل استثنائي"],
      EXCEPTIONAL_CLOSURE_RECOVERED: ["סגירה חריגה טופלה", "Exceptional closure resolved", "Исключительное закрытие разрешено", "تمت معالجة الإغلاق الاستثنائي"],
      TABLE_ENTRY_TOKEN_ISSUED: ["קישור כניסה לשולחן הונפק", "Table entry link issued", "Ссылка входа к столу выдана", "تم إصدار رابط دخول الطاولة"],
      TABLE_ENTRY_TOKEN_DISABLED: ["קישור כניסה לשולחן בוטל", "Table entry link disabled", "Ссылка входа к столу отключена", "تم تعطيل رابط دخول الطاولة"],
      TABLE_ENTRY_TOKEN_REPLACED: ["קישור כניסה לשולחן הוחלף", "Table entry link replaced", "Ссылка входа к столу заменена", "تم استبدال رابط دخول الطاولة"],
      ORDER_LINE_APPROVED: ["שורת הזמנה אושרה", "Order line approved", "Строка заказа одобрена", "تمت الموافقة على سطر الطلب"],
      STATION_PAUSED: ["תחנה הושהתה", "Station paused", "Станция приостановлена", "تم إيقاف المحطة مؤقتًا"],
      STATION_RESUMED: ["תחנה חזרה לפעילות", "Station resumed", "Станция возобновила работу", "استأنفت المحطة العمل"],
      TABLE_CREATED: ["שולחן נוצר", "Table created", "Стол создан", "تم إنشاء الطاولة"],
      TABLE_SETTINGS_UPDATED: ["הגדרות שולחן עודכנו", "Table settings updated", "Настройки стола обновлены", "تم تحديث إعدادات الطاولة"],
      TABLE_DELETED: ["שולחן נמחק", "Table deleted", "Стол удалён", "تم حذف الطاولة"],
      PREPARATION_CARD_READY: ["כרטיס הכנה מוכן", "Preparation card ready", "Карточка готова", "بطاقة التحضير جاهزة"],
      PREPARATION_CARD_SERVED: ["כרטיס הכנה הוגש", "Preparation card served", "Карточка подана", "تم تقديم بطاقة التحضير"],
      PREPARATION_CARD_UNDO_READY: ["סימון מוכנות בוטל", "Ready status undone", "Готовность отменена", "تم التراجع عن الجاهزية"],
      PREPARATION_CARD_UNDO_SERVED: ["סימון הגשה בוטל", "Serving status undone", "Подача отменена", "تم التراجع عن التقديم"],
      ORDER_LINE_REJECTED: ["שורת הזמנה נדחתה", "Order line rejected", "Строка заказа отклонена", "تم رفض سطر الطلب"],
      ORDER_LINE_VOIDED: ["שורת הזמנה בוטלה", "Order line voided", "Строка заказа аннулирована", "تم إلغاء سطر الطلب"],
      ORDER_LINE_COMPED: ["שורת הזמנה זוכתה", "Order line comped", "Строка заказа списана как комплимент", "تم إعفاء سطر الطلب"],
      ORDER_ADJUSTED: ["ההזמנה עודכנה", "Order adjusted", "Заказ изменён", "تم تعديل الطلب"],
      ITEM_PAYMENT_ACCOUNT_RESERVED: ["יתרת תשלום נשמרה", "Payment balance reserved", "Остаток оплаты зарезервирован", "تم حجز رصيد الدفع"],
      ITEM_PAYMENT_ACCOUNT_PAID: ["יתרת תשלום שולמה", "Payment balance paid", "Остаток оплаты оплачен", "تم دفع رصيد الدفع"],
      ITEM_PAYMENT_ACCOUNT_CANCELLED: ["יתרת תשלום בוטלה", "Payment balance cancelled", "Остаток оплаты отменён", "تم إلغاء رصيد الدفع"],
      ITEM_PAYMENT_ACCOUNT_CLOSED: ["יתרת תשלום נסגרה", "Payment balance closed", "Остаток оплаты закрыт", "تم إغلاق رصيد الدفع"],
      PAYMENT_RECORDED: ["תשלום נרשם", "Payment recorded", "Оплата записана", "تم تسجيل الدفع"],
      PAYMENT_FAILED: ["התשלום נכשל", "Payment failed", "Оплата не прошла", "فشل الدفع"],
      CASH_COLLECTION_REVERSED: ["גביית מזומן בוטלה", "Cash collection reversed", "Получение наличных отменено", "تم عكس تحصيل النقد"],
      GUEST_PAYMENT_REQUEST_CANCELLED: ["בקשת תשלום של אורח בוטלה", "Guest payment request cancelled", "Запрос оплаты гостя отменён", "تم إلغاء طلب دفع الضيف"],
      SERVICE_REQUEST_COMPLETED: ["בקשת שירות הושלמה", "Service request completed", "Запрос обслуживания выполнен", "اكتمل طلب الخدمة"],
      SERVICE_REQUEST_RECALLED: ["בקשת שירות הוחזרה", "Service request recalled", "Запрос обслуживания возвращён", "أُعيد طلب الخدمة"],
      STAFF_ORDER_SUBMITTED: ["הזמנת צוות נשלחה", "Staff order submitted", "Заказ персонала отправлен", "أُرسل طلب الطاقم"],
      STATION_CREATED: ["תחנה נוצרה", "Station created", "Станция создана", "تم إنشاء المحطة"],
      STATION_UPDATED: ["תחנה עודכנה", "Station updated", "Станция обновлена", "تم تحديث المحطة"],
      STATION_ASSIGNMENT_CHANGED: ["שיוך תחנה השתנה", "Station assignment changed", "Назначение станции изменено", "تم تغيير تعيين المحطة"],
      PREPARATION_RETURNED: ["הכנה הוחזרה", "Preparation returned", "Приготовление возвращено", "أُعيد التحضير"],
      PREPARATION_RECALLED: ["הכנה הוחזרה לתחנה", "Preparation recalled", "Приготовление отозвано", "استُدعي التحضير"],
      LINKED_COURSE_CANCELLED: ["מנה מקושרת בוטלה", "Linked course cancelled", "Связанное блюдо отменено", "أُلغي الطبق المرتبط"],
      REMAKE_REQUESTED: ["הכנה חוזרת התבקשה", "Remake requested", "Запрошено повторное приготовление", "طُلب إعادة التحضير"],
      REMAKE_PRICED: ["הכנה חוזרת תומחרה", "Remake priced", "Повторное приготовление оценено", "سُعّرت إعادة التحضير"],
      GUEST_COMPLAINT_RECORDED: ["תלונת אורח נרשמה", "Guest complaint recorded", "Жалоба гостя записана", "سُجّلت شكوى الضيف"],
      COMPLAINT_ACKNOWLEDGED: ["תלונה אושרה לקבלה", "Complaint acknowledged", "Жалоба принята", "تم الإقرار بالشكوى"],
      UNPAID_SEAT_CLOSED: ["מושב לא שולם נסגר", "Unpaid seat closed", "Неоплаченное место закрыто", "أُغلق مقعد غير مدفوع"],
      STOCK_CHANGED: ["מלאי עודכן", "Stock changed", "Остаток изменён", "تم تغيير المخزون"],
      GUEST_LIMIT_UPDATED: ["מגבלת אורחים עודכנה", "Guest limit updated", "Лимит гостей обновлён", "تم تحديث حد الضيوف"],
      WAITLIST_ADDED: ["נוסף לרשימת המתנה", "Added to waitlist", "Добавлен в лист ожидания", "أُضيف إلى قائمة الانتظار"],
      WAITLIST_REMOVED: ["הוסר מרשימת המתנה", "Removed from waitlist", "Удалён из листа ожидания", "أُزيل من قائمة الانتظار"],
      WAITLIST_SEATED: ["מרשימת המתנה הושב", "Waitlist guest seated", "Гость из листа ожидания посажен", "أُجلس ضيف من قائمة الانتظار"],
      FLOOR_PLAN_SAVED: ["תוכנית הרצפה נשמרה", "Floor plan saved", "План зала сохранён", "حُفظ مخطط الصالة"],
      STAFF_INVITED: ["עובד הוזמן", "Staff invited", "Сотрудник приглашён", "تمت دعوة أحد الطاقم"],
      STAFF_INVITE_RESENT: ["הזמנת עובד נשלחה שוב", "Staff invite resent", "Приглашение сотрудника отправлено снова", "أُعيد إرسال دعوة الطاقم"],
      STAFF_INVITE_CANCELLED: ["הזמנת עובד בוטלה", "Staff invite cancelled", "Приглашение сотрудника отменено", "أُلغيت دعوة الطاقم"],
      STAFF_INVITE_REDEEMED: ["הזמנת עובד מומשה", "Staff invite redeemed", "Приглашение сотрудника принято", "تم قبول دعوة الطاقم"],
      STAFF_ROLE_CHANGED: ["תפקיד עובד שונה", "Staff role changed", "Роль сотрудника изменена", "تم تغيير دور الطاقم"],
      CASH_COUNT_RECORDED: ["ספירת מזומן נרשמה", "Cash count recorded", "Подсчёт наличных записан", "سُجّل عدّ النقد"],
      STAFF_DEACTIVATED: ["גישת עובד הושבתה", "Staff access deactivated", "Доступ сотрудника отключён", "تم إيقاف وصول الطاقم"],
      STAFF_REACTIVATED: ["גישת עובד הופעלה מחדש", "Staff access reactivated", "Доступ сотрудника восстановлен", "أُعيد تفعيل وصول الطاقم"],
      TABLE_ENTRY_TOKEN_REVOKED: ["קישור כניסה לשולחן בוטל לצמיתות", "Table entry link revoked", "Ссылка входа к столу отозвана", "أُلغي رابط دخول الطاولة نهائياً"],
      SCRUB_RETAINED_VOICE: ["תמלילי קול שמורים נוקו", "Retained voice transcripts scrubbed", "Сохранённые голосовые расшифровки очищены", "تم مسح نصوص الصوت المحفوظة"],
    };
    const row = Object.hasOwn(labels, action) ? labels[action] : undefined;
    if (row) return tr(...row);
    return <details>
      <summary>{tr("פעולה לא מוכרת", "Unknown action", "Неизвестное действие", "إجراء غير معروف")}</summary>
      <bdi>{action}</bdi>
    </details>;
  };

  const sequence = useRef(0);
  const load = useCallback(async (after?: AuditHistoryCursor) => {
    const version = ++sequence.current;
    setLoading(true);
    setFailed(false);
    try {
      const page = after ? await getAuditHistory(getDb(), restaurantId, branchId, after)
        : await getAuditHistory(getDb(), restaurantId, branchId);
      if (sequence.current === version) {
        setRows(previous => after ? [...(previous ?? []), ...page.rows] : page.rows);
        setCursor(page.next);
      }
    } catch {
      if (sequence.current === version) setFailed(true);
    } finally {
      if (sequence.current === version) setLoading(false);
    }
  }, [restaurantId, branchId]);

  useEffect(() => {
    const guard = sequence;
    setRows(null);
    setCursor(undefined);
    void load();
    return () => { guard.current++; };
  }, [load]);

  return (
    <section className="floor-section audit-history" aria-label={title}>
      <h3>{title}</h3>
      {failed && <p role="alert" className="login-error">{tr("טעינת היסטוריית הביקורת נכשלה", "Could not load audit history", "Не удалось загрузить историю аудита", "تعذر تحميل سجل التدقيق")}</p>}
      {rows?.length === 0 && <p>{tr("אין אירועים", "No audit events recorded", "Событий пока нет", "لا توجد أحداث تدقيق")}</p>}
      {rows && rows.length > 0 && (
        <ul className="floor-lines">
          {rows.map((row) => (
            <li key={row.id}>
              <strong>{actionLabel(row.action)}</strong>
              <span>
                <bdi>{row.actorName || tr("לא ידוע", "Unknown", "Неизвестно", "غير معروف")}</bdi>
                {" · "}
                {roleLabel(row.role)}
                {row.at !== null && <> · <time>{new Date(row.at).toLocaleString(locale)}</time></>}
                {row.affected.length > 0 && <small>{row.affected.map(affectedLabel).join(" · ")}</small>}
                {row.reason && <small dir="auto">{tr("סיבה", "Reason", "Причина", "السبب")}: {row.reason}</small>}
                {formatValue(row.before) && <small>{tr("לפני", "Before", "До", "قبل")}: {formatValue(row.before)}</small>}
                {formatValue(row.after) && <small>{tr("אחרי", "After", "После", "بعد")}: {formatValue(row.after)}</small>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {cursor && <button type="button" className="secondary-action" disabled={loading} onClick={() => void load(cursor)}>
        {tr("טעינת אירועים נוספים", "Load more", "Загрузить ещё", "تحميل المزيد")}
      </button>}
      <button type="button" className="secondary-action" disabled={loading} onClick={() => void load()}>
        {loading ? "…" : failed ? tr("ניסיון חוזר", "Retry", "Повторить", "إعادة المحاولة") : rows ? tr("רענון", "Refresh", "Обновить", "تحديث") : title}
      </button>
    </section>
  );
}

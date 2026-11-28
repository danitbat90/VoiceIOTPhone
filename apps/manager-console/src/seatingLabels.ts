import type { Locale } from "@voice-iot-waiter/i18n";
import type { SeatingVisualStatus } from "@voice-iot-waiter/firebase-data";

export interface SeatingLabels {
  title: string;
  intro: string;
  inside: string;
  patio: string;
  unassigned: string;
  layoutMissing: string;
  emptyArea: string;
  legend: string;
  status: Record<SeatingVisualStatus, string>;
  joined: string;
  guests: string;
  limit: string;
  seatedFor: string;
  minutes: string;
  balance: string;
  paid: string;
  orders: string;
  noBill: string;
  open: string;
  seatedGuests: string;
  saveLimit: string;
  closeSession: string;
  closeConfirm: string;
  clear: string;
  clearUnpaid: string;
  acknowledgeUnpaid: string;
  move: string;
  moveUnavailable: string;
  details: string;
  guestLink: string;
  waitlist: string;
  waitlistHostess: string;
  addParty: string;
  guestName: string;
  partySize: string;
  phone: string;
  notes: string;
  waiting: string;
  remove: string;
  seat: string;
  seatHint: string;
  seating: string;
  noWait: string;
  selectFree: string;
  inactive: string;
  denied: string;
  failed: string;
  full: string;
  keptWaitlist: string;
  opened: string;
  cleared: string;
  closed: string;
  limitSaved: string;
  unnamedGuest: string;
  loading: string;
  refreshStale: string;
  alreadyOpen: string;
  currentLimit: string;
  noGuestLimit: string;
  balanceBlocksClose: string;
  ordersBlockClose: string;
  closeNeedsManager: string;
  alreadySeating: string;
  waitlistKeptOpen: string;
  seatIncomplete: string;
  editFloor: string;
  saveLayout: string;
  cancelEdit: string;
  unsaved: string;
  editingBanner: string;
  discardLayout: string;
  layoutSaved: string;
  layoutInvalid: string;
  assignArea: string;
  unplaced: string;
  leaveTitle: string;
  leaveMessage: string;
  leaveStay: string;
  leaveDiscard: string;
}

const en: SeatingLabels = {
  title: "Seating",
  intro: "Choose a table to seat guests, see who joined, or clear it after the visit.",
  inside: "Inside",
  patio: "Patio",
  unassigned: "No area yet",
  layoutMissing: "These tables have no saved floor position, so they are shown in a grid. A position needs area plus posX and posY from 0 to 100.",
  emptyArea: "No tables in this area.",
  legend: "Table status",
  status: {
    FREE: "Free",
    SEATED: "Seated",
    PAYING: "Paying",
    NEEDS_CLEARING: "Needs clearing",
    NEEDS_ATTENTION: "Needs attention",
  },
  joined: "Joined",
  guests: "Seated guests",
  limit: "Guest limit",
  seatedFor: "Seated for",
  minutes: "min",
  balance: "Outstanding",
  paid: "Paid",
  orders: "Open orders",
  noBill: "No bill yet",
  open: "Open table for guests",
  seatedGuests: "Number seated",
  saveLimit: "Update guest limit",
  closeSession: "Close table session",
  closeConfirm: "Close this table session? The QR link stays as it is. Clearing the table is a separate step.",
  clear: "Clear table",
  clearUnpaid: "This visit still has an unpaid balance. Clearing the table does not settle or delete it.",
  acknowledgeUnpaid: "I understand the balance stays on the closed visit",
  move: "Move table",
  moveUnavailable: "Moving a table is not available yet. A move has to take the open visit, guests, bill, and kitchen tickets together, and that complete transfer does not exist.",
  details: "Table details",
  guestLink: "Guest entry link",
  waitlist: "Waitlist",
  waitlistHostess: "Only the hostess changes the waitlist.",
  addParty: "Add to waitlist",
  guestName: "Guest name",
  partySize: "Party size",
  phone: "Phone",
  notes: "Notes",
  waiting: "Waiting",
  remove: "Remove",
  seat: "Seat",
  seatHint: "Choose a free table to seat this party.",
  seating: "Seating…",
  noWait: "Nobody is waiting.",
  selectFree: "Select a free table",
  inactive: "This table is not accepting guests.",
  denied: "You cannot do that here.",
  failed: "That did not work. Nothing was discarded.",
  full: "The guest limit has been reached.",
  keptWaitlist: "The table was not opened, so the waitlist entry is still here.",
  opened: "The table is open for guests.",
  cleared: "The table is free.",
  closed: "The table session is closed. Clear the table when it has been reset.",
  limitSaved: "Guest limit updated.",
  unnamedGuest: "Guest",
  loading: "Loading the floor…",
  refreshStale: "The floor could not be refreshed. What you see may be out of date.",
  alreadyOpen: "This table is already open.",
  currentLimit: "The guest limit on this visit is",
  noGuestLimit: "This visit has no guest limit.",
  balanceBlocksClose: "An outstanding balance is still open, so this visit cannot close normally.",
  ordersBlockClose: "Open orders are still on this visit, so it cannot close normally.",
  closeNeedsManager: "This visit still has a bill or open orders, so it cannot close normally. A shift manager or platform admin has to close it with a reason.",
  alreadySeating: "This party is already being seated.",
  waitlistKeptOpen: "This table is already open, so the waitlist entry was kept.",
  seatIncomplete: "The table was opened, but the waitlist entry is still here.",
  editFloor: "Edit floor plan",
  saveLayout: "Save changes",
  cancelEdit: "Cancel",
  unsaved: "Unsaved changes",
  editingBanner: "Editing the floor plan. Drag tables to place them. Nothing is saved until you choose Save changes.",
  discardLayout: "Discard unsaved floor plan changes?",
  layoutSaved: "Floor plan saved.",
  layoutInvalid: "Those positions are not on the floor plan. Nothing was saved.",
  assignArea: "Area",
  unplaced: "Not on the map yet. Drag a table onto the floor plan.",
  leaveTitle: "Unsaved floor plan",
  leaveMessage: "You have unsaved floor plan changes. Stay to keep editing, or discard them and continue.",
  leaveStay: "Stay and keep editing",
  leaveDiscard: "Discard and continue",
};

const he: SeatingLabels = {
  ...en,
  title: "הושבה",
  intro: "בחרו שולחן כדי להושיב אורחים, לראות מי הצטרף, או לפנות אותו אחרי הביקור.",
  inside: "פנים",
  patio: "מרפסת",
  unassigned: "עדיין ללא אזור",
  layoutMissing: "לשולחנות האלה אין מיקום שמור על המפה, ולכן הם מוצגים ברשת. מיקום דורש אזור וגם posX ו-posY בין 0 ל-100.",
  emptyArea: "אין שולחנות באזור הזה.",
  legend: "מצב השולחן",
  status: {
    FREE: "פנוי",
    SEATED: "תפוס",
    PAYING: "בתשלום",
    NEEDS_CLEARING: "ממתין לפינוי",
    NEEDS_ATTENTION: "דורש תשומת לב",
  },
  joined: "הצטרפו",
  guests: "סועדים שיישבו",
  limit: "מגבלת אורחים",
  seatedFor: "יושבים כבר",
  minutes: "דק׳",
  balance: "יתרה לתשלום",
  paid: "שולם",
  orders: "הזמנות פתוחות",
  noBill: "עדיין אין חשבון",
  open: "פתיחת השולחן לאורחים",
  seatedGuests: "מספר היושבים",
  saveLimit: "עדכון מגבלת האורחים",
  closeSession: "סגירת ביקור השולחן",
  closeConfirm: "לסגור את ביקור השולחן? קישור ה-QR נשאר כפי שהוא. פינוי השולחן הוא פעולה נפרדת.",
  clear: "פינוי השולחן",
  clearUnpaid: "לביקור הזה עדיין יש יתרה שלא שולמה. פינוי השולחן לא סוגר את החוב ולא מוחק אותו.",
  acknowledgeUnpaid: "אני מבין שהיתרה נשארת על הביקור שנסגר",
  move: "העברת שולחן",
  moveUnavailable: "העברת שולחן עדיין לא זמינה. העברה צריכה לקחת יחד את הביקור, האורחים, החשבון וכרטיסי המטבח, והעברה מלאה כזאת לא קיימת.",
  details: "פרטי השולחן",
  guestLink: "קישור כניסה לאורחים",
  waitlist: "רשימת המתנה",
  waitlistHostess: "רק המארחת משנה את רשימת ההמתנה.",
  addParty: "הוספה לרשימה",
  guestName: "שם האורח",
  partySize: "גודל הקבוצה",
  phone: "טלפון",
  notes: "הערות",
  waiting: "ממתינים",
  remove: "הסרה",
  seat: "הושבה",
  seatHint: "בחרו שולחן פנוי כדי להושיב את הקבוצה.",
  seating: "מושיבים…",
  noWait: "אין ממתינים.",
  selectFree: "בחרו שולחן פנוי",
  inactive: "השולחן הזה לא מקבל אורחים.",
  denied: "אין הרשאה לפעולה הזאת.",
  failed: "הפעולה לא הצליחה. שום דבר לא נמחק.",
  full: "מגבלת האורחים מלאה.",
  keptWaitlist: "השולחן לא נפתח, ולכן הרשומה נשארה ברשימה.",
  opened: "השולחן פתוח לאורחים.",
  cleared: "השולחן פנוי.",
  closed: "ביקור השולחן נסגר. פנו את השולחן אחרי שהוא סודר.",
  limitSaved: "מגבלת האורחים עודכנה.",
  unnamedGuest: "אורח",
  loading: "טוענים את המפה…",
  refreshStale: "לא הצלחנו לרענן. מה שמוצג עלול שלא להיות מעודכן.",
  alreadyOpen: "השולחן הזה כבר פתוח.",
  currentLimit: "מגבלת האורחים בביקור הזה היא",
  noGuestLimit: "לביקור הזה אין מגבלת אורחים.",
  balanceBlocksClose: "עדיין יש יתרה לתשלום, ולכן אי אפשר לסגור את הביקור כרגיל.",
  ordersBlockClose: "עדיין יש הזמנות פתוחות, ולכן אי אפשר לסגור את הביקור כרגיל.",
  closeNeedsManager: "אי אפשר לסגור את הביקור כרגיל כי נשארו תשלום או הזמנות פתוחות. מנהל משמרת או מנהל מערכת צריך לסגור אותו עם סיבה.",
  alreadySeating: "את הקבוצה הזאת כבר מושיבים.",
  waitlistKeptOpen: "השולחן כבר פתוח, ולכן הרשומה נשארה ברשימת ההמתנה.",
  seatIncomplete: "השולחן נפתח, אבל הרשומה עדיין ברשימת ההמתנה.",
  editFloor: "עריכת מפת ההושבה",
  saveLayout: "שמירת שינויים",
  cancelEdit: "ביטול",
  unsaved: "שינויים שלא נשמרו",
  editingBanner: "עריכת מפת ההושבה. גררו שולחנות למיקום. שום דבר לא נשמר עד שבוחרים שמירת שינויים.",
  discardLayout: "לבטל שינויים שלא נשמרו במפת ההושבה?",
  layoutSaved: "מפת ההושבה נשמרה.",
  layoutInvalid: "המיקומים האלה לא על מפת ההושבה. שום דבר לא נשמר.",
  assignArea: "אזור",
  unplaced: "עדיין לא על המפה. גררו שולחן אל התרשים.",
  leaveTitle: "מפת הושבה שלא נשמרה",
  leaveMessage: "יש שינויים שלא נשמרו במפת ההושבה. אפשר להישאר ולערוך, או לבטל אותם ולהמשיך.",
  leaveStay: "להישאר ולהמשיך לערוך",
  leaveDiscard: "לבטל ולהמשיך",
};

const ar: SeatingLabels = {
  ...en,
  title: "الجلوس",
  intro: "اختاروا طاولة لإجلاس الضيوف، أو لمعرفة من انضم، أو لتفريغها بعد الزيارة.",
  inside: "الداخل",
  patio: "التراس",
  unassigned: "بدون منطقة بعد",
  layoutMissing: "هذه الطاولات بلا موضع محفوظ على المخطط، لذلك تظهر في شبكة. الموضع يحتاج إلى منطقة وposX وposY بين 0 و100.",
  emptyArea: "لا توجد طاولات في هذه المنطقة.",
  legend: "حالة الطاولة",
  status: {
    FREE: "فارغة",
    SEATED: "مشغولة",
    PAYING: "تدفع",
    NEEDS_CLEARING: "بحاجة للتنظيف",
    NEEDS_ATTENTION: "تحتاج انتباهاً",
  },
  joined: "انضموا",
  guests: "عدد الجالسين",
  limit: "حد الضيوف",
  seatedFor: "جالسون منذ",
  minutes: "د",
  balance: "المتبقي",
  paid: "مدفوع",
  orders: "طلبات مفتوحة",
  noBill: "لا توجد فاتورة بعد",
  open: "فتح الطاولة للضيوف",
  seatedGuests: "عدد الجالسين",
  saveLimit: "تحديث حد الضيوف",
  closeSession: "إغلاق جلسة الطاولة",
  closeConfirm: "إغلاق جلسة الطاولة؟ يبقى رابط QR كما هو. تنظيف الطاولة خطوة منفصلة.",
  clear: "تنظيف الطاولة",
  clearUnpaid: "ما زال لهذه الزيارة رصيد غير مدفوع. تنظيف الطاولة لا يسوي الرصيد ولا يحذفه.",
  acknowledgeUnpaid: "أفهم أن الرصيد يبقى على الزيارة المغلقة",
  move: "نقل الطاولة",
  moveUnavailable: "نقل الطاولة غير متاح بعد. النقل يجب أن ينقل الزيارة والضيوف والفاتورة وتذاكر المطبخ معاً، وهذا النقل الكامل غير موجود.",
  details: "تفاصيل الطاولة",
  guestLink: "رابط دخول الضيوف",
  waitlist: "قائمة الانتظار",
  waitlistHostess: "المضيفة فقط هي التي تعدّل قائمة الانتظار.",
  addParty: "إضافة إلى القائمة",
  guestName: "اسم الضيف",
  partySize: "حجم المجموعة",
  phone: "الهاتف",
  notes: "ملاحظات",
  waiting: "ينتظرون",
  remove: "إزالة",
  seat: "إجلاس",
  seatHint: "اختاروا طاولة فارغة لإجلاس هذه المجموعة.",
  seating: "جارٍ الإجلاس…",
  noWait: "لا أحد ينتظر.",
  selectFree: "اختاروا طاولة فارغة",
  inactive: "هذه الطاولة لا تستقبل ضيوفاً.",
  denied: "لا يمكنك تنفيذ ذلك هنا.",
  failed: "لم ينجح ذلك. لم يُحذف شيء.",
  full: "تم بلوغ حد الضيوف.",
  keptWaitlist: "لم تُفتح الطاولة، لذلك بقي الاسم في قائمة الانتظار.",
  opened: "الطاولة مفتوحة للضيوف.",
  cleared: "الطاولة فارغة.",
  closed: "أُغلقت جلسة الطاولة. نظّفوها بعد ترتيب المكان.",
  limitSaved: "تم تحديث حد الضيوف.",
  unnamedGuest: "ضيف",
  loading: "يجري تحميل المخطط…",
  refreshStale: "تعذّر التحديث. ما يظهر قد لا يكون محدّثًا.",
  alreadyOpen: "هذه الطاولة مفتوحة بالفعل.",
  currentLimit: "حد الضيوف في هذه الزيارة هو",
  noGuestLimit: "هذه الزيارة بلا حد للضيوف.",
  balanceBlocksClose: "ما زال هناك رصيد غير مدفوع، لذلك لا يمكن إغلاق الزيارة بشكل عادي.",
  ordersBlockClose: "ما زالت هناك طلبات مفتوحة، لذلك لا يمكن إغلاق الزيارة بشكل عادي.",
  closeNeedsManager: "لا يمكن إغلاق الزيارة بشكل عادي بسبب رصيد أو طلبات مفتوحة. يجب أن يغلقها مدير وردية أو مدير النظام مع ذكر السبب.",
  alreadySeating: "يجري إجلاس هذه المجموعة بالفعل.",
  waitlistKeptOpen: "الطاولة مفتوحة بالفعل، لذلك بقيت المجموعة في قائمة الانتظار.",
  seatIncomplete: "فُتحت الطاولة، لكن المجموعة ما زالت في قائمة الانتظار.",
  editFloor: "تعديل مخطط الصالة",
  saveLayout: "حفظ التغييرات",
  cancelEdit: "إلغاء",
  unsaved: "تغييرات غير محفوظة",
  editingBanner: "تعديل مخطط الصالة. اسحبوا الطاولات لوضعها. لا يُحفظ شيء حتى تختاروا حفظ التغييرات.",
  discardLayout: "هل تريدون تجاهل تغييرات المخطط غير المحفوظة؟",
  layoutSaved: "تم حفظ مخطط الصالة.",
  layoutInvalid: "هذه المواضع ليست على المخطط. لم يُحفظ شيء.",
  assignArea: "المنطقة",
  unplaced: "ليست على المخطط بعد. اسحبوا الطاولة إلى المخطط.",
  leaveTitle: "مخطط غير محفوظ",
  leaveMessage: "توجد تغييرات غير محفوظة في المخطط. يمكنكم البقاء ومتابعة التعديل، أو تجاهلها والمتابعة.",
  leaveStay: "البقاء ومتابعة التعديل",
  leaveDiscard: "تجاهل التغييرات والمتابعة",
};

export function seatingLabels(locale: Locale): SeatingLabels {
  if (locale === "he") return he;
  if (locale === "ar") return ar;
  return en;
}

export function areaUsesFloorMap(tables: Array<{ posX: number | null; posY: number | null }>): boolean {
  return tables.length > 0 && tables.every((table) => table.posX !== null && table.posY !== null);
}

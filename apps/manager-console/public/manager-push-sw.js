/* No application caching: authenticated pages always load current application code. */
const CACHE = "gaia-manager-push-optin-v1";
const MARKER = new URL("/manager/.gaia-manager-push-marker", self.location.origin).href;
const tabs = new Set(["floor", "approvals", "runners", "stations"]);
const labels = {
  he: { approval: "נדרש אישור מנהל", reminder: "תזכורת לאישור מנהל", complaint: "תלונת אורח", remake: "נדרש טיפול במנה חלופית", payment: "נדרש טיפול בתשלום", late: "משימה מתעכבת", offline: "תחנה מנותקת", table: "שולחן", KITCHEN: "מטבח", BAR: "בר", RUNNERS: "ראנרים", HOSTESS: "מארחת" },
  en: { approval: "Manager approval required", reminder: "Approval reminder", complaint: "Guest complaint", remake: "Remake needs attention", payment: "Payment needs attention", late: "Overdue task", offline: "Station offline", table: "Table", KITCHEN: "Kitchen", BAR: "Bar", RUNNERS: "Runners", HOSTESS: "Hostess" },
  ar: { approval: "موافقة المدير مطلوبة", reminder: "تذكير بالموافقة", complaint: "شكوى ضيف", remake: "طبق بديل يحتاج إلى متابعة", payment: "الدفع يحتاج إلى متابعة", late: "مهمة متأخرة", offline: "المحطة غير متصلة", table: "طاولة", KITCHEN: "المطبخ", BAR: "البار", RUNNERS: "طاقم الخدمة", HOSTESS: "الاستقبال" },
  ru: { approval: "Требуется подтверждение", reminder: "Напоминание о подтверждении", complaint: "Жалоба гостя", remake: "Требуется замена блюда", payment: "Требуется внимание к оплате", late: "Просроченная задача", offline: "Станция не в сети", table: "Стол", KITCHEN: "Кухня", BAR: "Бар", RUNNERS: "Раннеры", HOSTESS: "Хостес" },
};
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function activeMarker() {
  const cache = await caches.open(CACHE);
  const response = await cache.match(MARKER);
  const marker = response && await response.json();
  return marker && marker.expiresAtMs > Date.now() ? marker : null;
}

async function show(data) {
  if (!data || !/^[a-f0-9]{64}$/.test(data.subscriptionId || "") || !/^[a-f0-9]{64}$/.test(data.eventKey || "")) return;
  const marker = await activeMarker();
  if (!marker || marker.subscriptionId !== data.subscriptionId || !/^[a-f0-9]{64}$/.test(data.leaseId || "") || marker.leaseId !== data.leaseId) return;
  const copy = labels[data.language] || labels.he;
  if (!copy[data.kind] || !tabs.has(data.tab)) return;
  const url = new URL("/manager/", self.location.origin);
  url.searchParams.set("alert", data.tab);
  if (/^[A-Za-z0-9_-]{1,180}$/.test(data.sessionId || "")) url.searchParams.set("session", data.sessionId);
  const body = data.kind === "offline"
    ? [copy[data.stationMode], String(data.stationLabel || "").slice(0, 40)].filter(Boolean).join(" · ")
    : data.tableLabel ? `${copy.table} ${String(data.tableLabel).slice(0, 40)}` : "";
  await self.registration.showNotification(`GAIA · ${copy[data.kind]}`, {
    body, tag: `gaia-manager-${data.eventKey}`, renotify: false, icon: "/manager/gaia-icon-192.png",
    data: { url: url.href, subscriptionId: data.subscriptionId, leaseId: data.leaseId },
  });
}

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    try { const message = event.data?.json(); await show(message?.data ?? message); } catch { /* In-app incident remains available. */ }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const marker = await activeMarker();
    if (!marker || marker.subscriptionId !== event.notification.data?.subscriptionId || marker.leaseId !== event.notification.data?.leaseId) return;
    const url = new URL(event.notification.data?.url || "/manager/", self.location.origin);
    if (url.origin !== self.location.origin || url.pathname !== "/manager/") return;
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const exact = clients.find((client) => client.url === url.href);
    if (exact) await exact.focus();
    else await self.clients.openWindow(url.href);
  })());
});

import { useEffect, useState } from "react";
import { disableManagerPush, enableManagerPush, managerPushConfigured, managerPushLocalEnabled, managerPushServerEnabled } from "./managerPushClient";

const messages = {
  he: { enable: "הפעלת התראות בטלפון", disable: "כיבוי התראות בטלפון", busy: "מעדכן התראות…", failed: "לא ניתן להפעיל התראות בטלפון. ההתראות במסך נשארו פעילות.", revoked: "ההתראות במכשיר כובו. לא ניתן לעדכן את השרת כרגע." },
  en: { enable: "Enable phone alerts", disable: "Disable phone alerts", busy: "Updating alerts…", failed: "Phone alerts are unavailable. In-app alerts remain active.", revoked: "Device alerts are off. Server registration could not be updated." },
  ar: { enable: "تفعيل تنبيهات الهاتف", disable: "إيقاف تنبيهات الهاتف", busy: "جار تحديث التنبيهات…", failed: "تنبيهات الهاتف غير متاحة. تبقى التنبيهات داخل التطبيق فعالة.", revoked: "تم إيقاف تنبيهات الجهاز. تعذر تحديث التسجيل على الخادم." },
  ru: { enable: "Включить уведомления телефона", disable: "Отключить уведомления телефона", busy: "Обновление уведомлений…", failed: "Уведомления телефона недоступны. Оповещения в приложении работают.", revoked: "Уведомления устройства отключены. Не удалось обновить серверную регистрацию." },
};

export function ManagerPushSettings({ uid, restaurantId, branchId, locale }: { uid: string; restaurantId: string; branchId: string; locale: string }) {
  const copy = messages[locale as keyof typeof messages] ?? messages.en;
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(() => managerPushLocalEnabled({ uid, restaurantId, branchId }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!managerPushConfigured()) return;
    let active = true;
    const scope = { uid, restaurantId, branchId, language: locale };
    void managerPushServerEnabled(scope).then((ok) => { if (active) setAvailable(ok); }).catch(() => { if (active) setAvailable(false); });
    const refresh = () => {
      if (!managerPushLocalEnabled(scope)) return;
      void enableManagerPush(scope, true).then(() => { if (active) setEnabled(true); }).catch(() => { if (active) setError(copy.failed); });
    };
    refresh();
    const timer = window.setInterval(refresh, 30 * 60 * 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, [uid, restaurantId, branchId, locale, copy.failed]);
  if (!available && !enabled) return null;
  async function toggle() {
    setBusy(true); setError("");
    try {
      if (enabled) {
        const revoked = await disableManagerPush();
        setEnabled(false);
        if (!revoked) setError(copy.revoked);
      } else {
        await enableManagerPush({ uid, restaurantId, branchId, language: locale });
        setEnabled(true);
      }
    } catch { setError(copy.failed); }
    finally { setBusy(false); }
  }
  return <div className="manager-push-settings">
    <button type="button" className="secondary-action" disabled={busy} aria-pressed={enabled} onClick={() => void toggle()}>
      {busy ? copy.busy : enabled ? copy.disable : copy.enable}
    </button>
    {error && <p role="alert" className="login-error">{error}</p>}
  </div>;
}

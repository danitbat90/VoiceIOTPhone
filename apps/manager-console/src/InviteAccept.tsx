import { LanguageSwitcher, ThemeToggle, useI18n } from "@voice-iot-waiter/i18n";
import { signInWithEmailAndPassword } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { useEffect, useState } from "react";
import { getFirebaseAuth, getFirebaseFunctions } from "./firebase";
import { platformLabels } from "./platformLabels";

interface Preview {
  email: string;
  displayName: string;
  role: string;
  restaurantName: string;
}

export function inviteTokenFromHash(hash = window.location.hash): string {
  const match = /^#invite=([a-f0-9]{64})$/.exec(hash);
  return match?.[1] ?? "";
}

export function InviteAccept({ token }: { token: string }) {
  const { locale } = useI18n();
  const labels = platformLabels(locale);
  const tr = (he: string, en: string, ru: string, ar: string) => locale === "he" ? he : locale === "ru" ? ru : locale === "ar" ? ar : en;
  const [preview, setPreview] = useState<Preview | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    httpsCallable<{ token: string }, Preview>(getFirebaseFunctions(), "previewStaffInvite")({ token })
      .then(({ data }) => {
        if (cancelled) return;
        setPreview(data);
        setDisplayName(data.displayName);
      })
      .catch(() => {
        if (!cancelled) setError(tr("ההזמנה אינה תקפה", "This invitation is invalid.", "Приглашение недействительно.", "هذه الدعوة غير صالحة."));
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await httpsCallable(getFirebaseFunctions(), "redeemStaffInvite")({ token, password, displayName });
      window.location.hash = "";
      await signInWithEmailAndPassword(getFirebaseAuth(), preview.email, password);
    } catch (err) {
      setError(tr("לא ניתן להשלים את ההזמנה", "The invitation could not be completed.", "Не удалось принять приглашение.", "تعذر إكمال الدعوة."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-screen">
      <div className="login-toolbar"><ThemeToggle /><LanguageSwitcher /></div>
      <form className="login" onSubmit={(event) => void submit(event)}>
        <p className="brand">GAIA</p>
        <h1>{tr("השלמת הזמנה", "Complete invitation", "Принять приглашение", "إكمال الدعوة")}</h1>
        {preview ? (
          <>
            <p className="sub">{preview.restaurantName} · {preview.role === "SHIFT_MANAGER" ? labels.manager : labels.owner}</p>
            <label htmlFor="invite-email">{labels.email}</label>
            <input id="invite-email" type="email" value={preview.email} readOnly />
            <label htmlFor="invite-name">{labels.displayName}</label>
            <input id="invite-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} required maxLength={120} />
            <label htmlFor="invite-password">{tr("סיסמה", "Password", "Пароль", "كلمة المرور")}</label>
            <input id="invite-password" type="password" autoComplete="new-password" minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} required />
          </>
        ) : !error ? <p className="sub">{tr("טוען הזמנה", "Loading invitation", "Загрузка приглашения", "جارٍ تحميل الدعوة")}</p> : null}
        {error && <p className="login-error" role="alert">{error}</p>}
        <button type="submit" disabled={busy || !preview}>{busy ? "…" : tr("יצירת חשבון", "Create account", "Создать аккаунт", "إنشاء حساب")}</button>
      </form>
    </div>
  );
}

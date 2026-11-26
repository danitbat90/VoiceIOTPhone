import { useState, type FormEvent } from "react";
import { useI18n } from "@voice-iot-waiter/i18n";

function cardLast4(number: string, expiry: string, cvv: string, name: string): string | null {
  const digits = number.replace(/\s+/g, "");
  if (!/^\d{13,19}$/.test(digits)) return null;
  const match = expiry.trim().match(/^(\d{2})\s*\/\s*(\d{2}|\d{4})$/);
  if (!match) return null;
  const month = Number(match[1]);
  const year = Number(match[2].length === 2 ? `20${match[2]}` : match[2]);
  if (month < 1 || month > 12) return null;
  const now = new Date();
  if (year * 12 + month < now.getFullYear() * 12 + now.getMonth() + 1) return null;
  if (!/^\d{3,4}$/.test(cvv.trim())) return null;
  if (name.trim().length < 2) return null;
  return digits.slice(-4);
}

export function DemoCardForm({
  amountLabel,
  busy,
  onCancel,
  onSubmit,
}: {
  amountLabel: string;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (last4: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [invalid, setInvalid] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const last4 = cardLast4(
      String(data.get("number") ?? ""),
      String(data.get("expiry") ?? ""),
      String(data.get("cvv") ?? ""),
      String(data.get("name") ?? ""),
    );
    if (!last4) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    void onSubmit(last4);
  }

  return (
    <form className="guest-card-form" autoComplete="off" onSubmit={submit}>
      <p>{t.guest.demoPayTitle}</p>
      <strong>{amountLabel}</strong>
      <p className="guest-note">{t.guest.demoPayNote}</p>
      <label>
        {t.guest.cardNumber}
        <input name="number" inputMode="numeric" autoComplete="off" placeholder="4242 4242 4242 4242" required />
      </label>
      <label>
        {t.guest.cardExpiry}
        <input name="expiry" inputMode="numeric" autoComplete="off" placeholder="12/30" required />
      </label>
      <label>
        {t.guest.cardCvv}
        <input name="cvv" inputMode="numeric" autoComplete="off" placeholder="123" required />
      </label>
      <label>
        {t.guest.cardName}
        <input name="name" autoComplete="off" required />
      </label>
      {invalid ? <p className="guest-error-inline" role="alert">{t.guest.cardInvalid}</p> : null}
      <button type="submit" disabled={busy}>{t.guest.demoPay}</button>
      <button type="button" disabled={busy} onClick={onCancel}>{t.guest.closeChat}</button>
    </form>
  );
}

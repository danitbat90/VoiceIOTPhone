import { useI18n } from "@voice-iot-waiter/i18n";
import { useState } from "react";
import { guestFlowLabels } from "./guestFlowLabels";

export function DemoCardForm({
  amountLabel,
  busy,
  blocked,
  failed,
  balance,
  onBack,
  onCancel,
  onSubmit,
}: {
  amountLabel: string;
  busy: boolean;
  blocked: boolean;
  failed: boolean;
  balance: string;
  onBack: () => void;
  onCancel: () => void;
  onSubmit: (last4: string) => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const labels = guestFlowLabels(locale);
  const [declined, setDeclined] = useState(false);
  return (
    <form className="guest-card-form" aria-labelledby="demo-title" aria-busy={busy} onSubmit={(event) => {
      event.preventDefault();
      if (busy || blocked) return;
      setDeclined(false);
      void onSubmit("4242");
    }}>
      <button type="button" className="guest-back" disabled={busy} onClick={onBack}>{t.guest.serviceBack}</button>
      <h2 id="demo-title" tabIndex={-1}>{t.guest.demoPayTitle}</h2>
      <strong className="guest-checkout-amount"><bdi>{amountLabel}</bdi></strong>
      <p className="guest-demo-method"><span aria-hidden="true">▣</span> <bdi>{t.guest.receiptMethod("4242")}</bdi></p>
      <p className="guest-note">{t.guest.demoPayNote}</p>
      {declined ? <p className="guest-error-inline" role="alert">{labels.declined}</p> : null}
      {balance ? <p role="status">{balance}</p> : null}
      <button type="submit" disabled={busy || blocked}>{busy ? t.common.working : declined || failed ? t.guest.retry : labels.simulate}</button>
      <button type="button" className="guest-secondary" disabled={busy || blocked || declined} onClick={() => setDeclined(true)}>{labels.decline}</button>
      <button type="button" className="guest-secondary" disabled={busy} onClick={onCancel}>{t.guest.serviceCancel}</button>
    </form>
  );
}

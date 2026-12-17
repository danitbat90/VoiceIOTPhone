import { useI18n } from "@voice-iot-waiter/i18n";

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
  return (
    <form className="guest-card-form" onSubmit={(event) => {
      event.preventDefault();
      if (!busy) void onSubmit("4242");
    }}>
      <p>{t.guest.demoPayTitle}</p>
      <strong>{amountLabel}</strong>
      <p className="guest-note">{t.guest.demoPayNote}</p>
      <button type="submit" disabled={busy}>{t.guest.demoPay}</button>
      <button type="button" disabled={busy} onClick={onCancel}>{t.guest.closeChat}</button>
    </form>
  );
}

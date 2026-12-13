import { MESSAGES } from "@voice-iot-waiter/i18n";

export function allergenName(locale: string, id: string): string {
  const pack = locale === "he" || locale === "ru" || locale === "ar" ? MESSAGES[locale] : MESSAGES.en;
  const labels = pack.guest.allergenLabels as Record<string, string>;
  return labels[id] ?? id;
}

export function allergenList(locale: string, ids: string[] | undefined): string {
  return (ids ?? []).filter(Boolean).map((id) => allergenName(locale, id)).join(", ");
}

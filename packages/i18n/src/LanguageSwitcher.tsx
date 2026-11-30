import { createElement } from "react";
import { STAFF_LOCALES, LOCALE_META, type Locale } from "./locales";
import { useI18n } from "./I18nProvider";

export function LanguageSwitcher({ className = "", locales = STAFF_LOCALES }: { className?: string; locales?: readonly Locale[] }) {
  const { locale, setLocale, t } = useI18n();

  return createElement(
    "div",
    {
      className: ["lang-switch", className].filter(Boolean).join(" "),
      role: "group",
      "aria-label": t.language,
    },
    locales.map((code) =>
      createElement(
        "button",
        {
          key: code,
          type: "button",
          className: locale === code ? "lang-btn is-active" : "lang-btn",
          "aria-pressed": locale === code,
          onClick: () => setLocale(code as Locale),
        },
        LOCALE_META[code].nativeLabel,
      ),
    ),
  );
}

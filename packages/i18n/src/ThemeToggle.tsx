import { createElement } from "react";
import { useI18n } from "./I18nProvider";
import { useTheme } from "./ThemeProvider";

function SunIcon() {
  return createElement(
    "svg",
    {
      className: "theme-toggle-icon",
      viewBox: "0 0 24 24",
      width: 16,
      height: 16,
      "aria-hidden": true,
    },
    createElement("circle", {
      cx: 12,
      cy: 12,
      r: 4,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
    }),
    createElement("path", {
      d: "M12 2v2.2M12 19.8V22M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2 12h2.2M19.8 12H22M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
      strokeLinecap: "round",
    }),
  );
}

function MoonIcon() {
  return createElement(
    "svg",
    {
      className: "theme-toggle-icon",
      viewBox: "0 0 24 24",
      width: 16,
      height: 16,
      "aria-hidden": true,
    },
    createElement("path", {
      d: "M19.5 13.2A7.5 7.5 0 0 1 10.8 4.5 7.8 7.8 0 1 0 19.5 13.2Z",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
      strokeLinejoin: "round",
    }),
  );
}

export function ThemeToggle({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const nextLabel = theme === "dark" ? t.themeLight : t.themeDark;

  return createElement(
    "button",
    {
      type: "button",
      className: ["theme-toggle", className].filter(Boolean).join(" "),
      "aria-label": `${t.theme}: ${nextLabel}`,
      title: nextLabel,
      onClick: toggleTheme,
    },
    theme === "dark" ? createElement(SunIcon) : createElement(MoonIcon),
    createElement("span", { className: "theme-toggle-label" }, nextLabel),
  );
}

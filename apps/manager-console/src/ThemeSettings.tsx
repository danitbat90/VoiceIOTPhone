import {
  canEditRestaurantTheme,
  updateRestaurantProfile,
  type RestaurantProfile,
  type UserRole,
} from "@voice-iot-waiter/firebase-data";
import { PALETTE_IDS, PALETTES, useI18n, useTheme } from "@voice-iot-waiter/i18n";
import { useState } from "react";
import { getDb } from "./firebase";
import { useUnsavedNavigationGuard } from "./navigationGuard";

export function ThemeSettings({
  restaurant,
  role,
}: {
  restaurant: RestaurantProfile;
  role: UserRole;
}) {
  const { t, dir } = useI18n();
  const {
    paletteId,
    savedPaletteId,
    palettePreview,
    previewPalette,
    cancelPalettePreview,
  } = useTheme();
  const canEdit = canEditRestaurantTheme(role);
  const dirty = canEdit && palettePreview !== null && palettePreview !== savedPaletteId;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useUnsavedNavigationGuard({
    when: dirty,
    dir,
    title: t.themeUnsavedTitle,
    message: t.themeUnsavedMessage,
    stay: t.themeStay,
    discard: t.themeDiscard,
    onDiscard: cancelPalettePreview,
  });

  async function save() {
    if (!canEdit || !dirty || !palettePreview) return;
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      await updateRestaurantProfile(getDb(), restaurant.id, { themeId: palettePreview });
      setMessage(t.themeSaved);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.themeSaveFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="theme-settings" dir={dir} aria-labelledby="theme-settings-title">
      <div className="theme-settings-copy">
        <h3 id="theme-settings-title">{t.themeSection}</h3>
        <p>{t.themeIntro}</p>
      </div>
      {message && <div className="notice success" role="status">{message}</div>}
      {error && <div className="notice error" role="alert">{error}</div>}
      <div className="theme-grid" role="listbox" aria-label={t.themeSection}>
        {PALETTE_IDS.map((id) => {
          const selected = paletteId === id;
          const saved = savedPaletteId === id;
          return (
            <button
              key={id}
              type="button"
              role="option"
              className={selected ? "theme-card is-selected" : "theme-card"}
              aria-selected={selected}
              aria-pressed={selected}
              disabled={!canEdit || busy}
              onClick={() => previewPalette(id)}
            >
              <span className="theme-swatches" aria-hidden="true">
                {PALETTES[id].swatches.map((color) => (
                  <i key={color} style={{ background: color }} />
                ))}
              </span>
              <span className="theme-card-name">{t.themeNames[id]}</span>
              {saved && <span className="theme-card-current">{t.themeCurrent}</span>}
            </button>
          );
        })}
      </div>
      <div className="theme-live" aria-label={t.themePreviewLabel}>
        <p className="eyebrow">{t.themePreviewLabel}</p>
        <div className="theme-live-layout">
          <article className="theme-live-card">
            <h3>{t.themePreviewDish}</h3>
            <p>{t.themePreviewAssistant}</p>
            <strong className="theme-live-price">{restaurant.currency === "ILS" ? "₪48" : `48 ${restaurant.currency}`}</strong>
            <button className="primary-action" type="button">{t.themePreviewAdd}</button>
          </article>
          <div className="theme-live-thread">
            <div className="conversation-message">
              <p>{t.themePreviewAssistant}</p>
            </div>
            <div className="conversation-message role-guest">
              <p>{t.themePreviewGuest}</p>
            </div>
            <label className="field">
              <span>{t.themePreviewNote}</span>
              <input readOnly value="" placeholder={t.themePreviewNote} />
            </label>
            <div className="theme-live-statuses">
              <span className="pill theme-status is-open">{t.themeStatusOpen}</span>
              <span className="pill theme-status is-paid">{t.themeStatusPaid}</span>
              <span className="notice success">{t.themePreviewLabel}</span>
            </div>
          </div>
        </div>
      </div>
      <div className="form-actions theme-actions">
        <button type="button" className="secondary-action" onClick={cancelPalettePreview} disabled={!dirty || busy}>
          {t.themeCancel}
        </button>
        <button type="button" className="primary-action" onClick={() => void save()} disabled={!dirty || busy}>
          {busy ? t.common.working : t.themeSave}
        </button>
      </div>
    </section>
  );
}

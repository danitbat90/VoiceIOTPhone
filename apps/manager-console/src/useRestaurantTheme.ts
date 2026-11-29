import { subscribeRestaurantProfile } from "@voice-iot-waiter/firebase-data";
import { useTheme } from "@voice-iot-waiter/i18n";
import { useEffect } from "react";
import { getDb } from "./firebase";

export function useRestaurantThemeId(themeId: string | null | undefined) {
  const { syncSavedPalette } = useTheme();
  useEffect(() => {
    if (themeId === undefined) return;
    syncSavedPalette(themeId);
  }, [themeId, syncSavedPalette]);
}

export function useRestaurantThemeSource(restaurantId: string | null | undefined) {
  const { syncSavedPalette } = useTheme();
  useEffect(() => {
    if (!restaurantId) return undefined;
    return subscribeRestaurantProfile(
      getDb(),
      restaurantId,
      (restaurant) => syncSavedPalette(restaurant?.themeId ?? null),
      () => syncSavedPalette(null),
    );
  }, [restaurantId, syncSavedPalette]);
}

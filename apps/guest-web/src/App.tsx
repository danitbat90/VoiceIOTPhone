import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@voice-iot-waiter/i18n";
import { publicTokenFromPath, type GuestJoinResult } from "./entryFlow";
import { createGuestServices } from "./firebaseGuest";
import { GuestExperience } from "./GuestExperience";

import { JoinTableScreen } from "./JoinTableScreen";

export function App() {
  const { t } = useI18n();
  const services = useMemo(() => createGuestServices(), []);
  const publicToken = publicTokenFromPath(window.location.pathname);
  const [visit, setVisit] = useState<GuestJoinResult | null>(null);
  useEffect(() => {
    document.title = `${t.brand} · ${visit?.session.restaurantName || t.guest.menuTitle}`;
  }, [t, visit]);
  return visit
    ? <GuestExperience joinedVisit={visit} services={services} openChatOnEntry />
    : <JoinTableScreen publicToken={publicToken} services={services} onJoined={setVisit} />;
}

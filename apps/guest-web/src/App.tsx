import { useMemo, useState } from "react";
import { publicTokenFromPath, type GuestJoinResult } from "./entryFlow";
import { createGuestServices } from "./firebaseGuest";
import { GuestExperience } from "./GuestExperience";

import { JoinTableScreen } from "./JoinTableScreen";

export function App() {
  const services = useMemo(() => createGuestServices(), []);
  const publicToken = publicTokenFromPath(window.location.pathname);
  const [visit, setVisit] = useState<GuestJoinResult | null>(null);
  return visit
    ? <GuestExperience joinedVisit={visit} services={services} openChatOnEntry />
    : <JoinTableScreen publicToken={publicToken} services={services} onJoined={setVisit} />;
}

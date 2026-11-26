import { useMemo } from "react";
import { publicTokenFromPath } from "./entryFlow";
import { createGuestServices } from "./firebaseGuest";
import { GuestExperience } from "./GuestExperience";

export function App() {
  const services = useMemo(() => createGuestServices(), []);
  const publicToken = publicTokenFromPath(window.location.pathname);
  return <GuestExperience publicToken={publicToken} services={services} />;
}

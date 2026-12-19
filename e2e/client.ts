import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import type { createVenue, Staff } from "./emulator";

type Venue = Awaited<ReturnType<typeof createVenue>>;
type Payload = Record<string, unknown>;
type Responses = {
  openTableSession: { sessionId: string; sessionCreated: boolean };
  joinOrCreateTableSession: { session: { id: string }; participantCreated: boolean };
  getGuestTablePreview: { status: string; joinedGuests: string[] };
  getGuestTableBill: {
    outstandingMinor: number; paidMinor: number; grossTotalMinor: number; reservedMinor?: number;
    sharedDraftsEnabled?: boolean; checkout: { mode: string };
    orders: { orderId: string; shared?: boolean; lines: { lineId: string; shares?: { participantId: string; amountMinor: number; status: string }[] }[] }[];
    cashRequests?: { intentId: string; billAmountMinor: number }[];
  };
  submitGuestOrder: { orderId: string; alreadySubmitted: boolean };
  submitStaffOrder: { orderId: string };
  createGuestPaymentRequest: { intentId: string };
  completeGuestCheckout: { paymentId: string; outstandingMinor: number };
  recordStaffPayment: { paymentId: string; alreadyReversed?: boolean; intentId?: string };
  requestGuestComplaint: { requestId: string; remakeId: string | null; taskId: string | null };
  requestRemake: { requestId: string; remakeId: string | null; taskId: string | null };
  priceRemake: { remakeId: string; charge: string; chargeMinor: number; alreadyPriced: boolean };
  setSharedDishAllocation: { orderId: string; mode: string; participantIds: string[] };
  seatWaitlistParty: { sessionId: string; fromTableId: string; toTableId: string };
  getEndOfDayReport: { cashMinor: number; salesMinor: number; vatMinor: number; dishes: unknown[] };
  createStationInvite: { secret: string };
  executeGuestLiveVoiceTool: { ok: boolean; sentToKitchen: boolean; cart?: { lines: unknown[] } };
};

// Called only after createVenue's loopback checks. Each actor has an independent
// Auth instance and uses the real callable protocol, never Admin for actions.
export function clientPool(venue: Venue) {
  const sessions: (() => Promise<void>)[] = [];
  async function actor(role: Staff | "guest" = "guest") {
    const app = initializeApp({ apiKey: "emulator-only", projectId: "demo-voice-iot-waiter" }, randomUUID());
    const auth = getAuth(app);
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    const functions = getFunctions(app, "europe-west1");
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
    sessions.push(async () => { await signOut(auth); await deleteApp(app); });
    const { user } = role === "guest" ? await signInAnonymously(auth)
      : await signInWithEmailAndPassword(auth, venue.credentials[role].email, venue.credentials[role].password);
    if (role === "guest") venue.accounts.add(user.uid);
    async function call<K extends string>(name: K, data: Payload) {
      type Result = K extends keyof Responses ? Responses[K] : unknown;
      return (await httpsCallable<Payload, Result>(functions, name)(data)).data;
    }
    return { uid: user.uid, call };
  }
  return { actor, close: () => Promise.all(sessions.map(end => end())) };
}

export type Actor = Awaited<ReturnType<ReturnType<typeof clientPool>["actor"]>>;

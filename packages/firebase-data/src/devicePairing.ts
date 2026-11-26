import { httpsCallable, type Functions } from "firebase/functions";

export interface CreateDeviceBrowserHandoffResult {
  handoffId: string;
  ticket: string;
  deviceId: string;
  expiresAt: string;
  ttlSeconds: number;
  launchUrl: string;
}

export interface RedeemDeviceBrowserHandoffResult {
  customToken: string;
  deviceId: string;
  publicId: string;
  restaurantId: string;
  branchId: string;
  tableId: string;
  tableLabel: string;
  name: string;
  language: string;
  volume: number;
  configVersion: number;
  type: "VIRTUAL" | "PHYSICAL";
}

/** Pi shell (already signed in as the paired device): mint a one-time hosted UI launch URL. */
export async function createDeviceBrowserHandoff(
  functionsClient: Functions,
  input: { deviceId: string; launchBaseUrl?: string },
): Promise<CreateDeviceBrowserHandoffResult> {
  const callable = httpsCallable<typeof input, CreateDeviceBrowserHandoffResult>(
    functionsClient,
    "createDeviceBrowserHandoff",
  );
  const result = await callable({
    deviceId: String(input.deviceId ?? "").trim(),
    launchBaseUrl: input.launchBaseUrl?.trim() || undefined,
  });
  return result.data;
}

/** Hosted /device/ page: exchange handoff ticket for a custom token (same Auth uid). */
export async function redeemDeviceBrowserHandoff(
  functionsClient: Functions,
  ticket: string,
): Promise<RedeemDeviceBrowserHandoffResult> {
  const callable = httpsCallable<{ ticket: string }, RedeemDeviceBrowserHandoffResult>(
    functionsClient,
    "redeemDeviceBrowserHandoff",
  );
  const result = await callable({ ticket: String(ticket ?? "").trim() });
  return result.data;
}

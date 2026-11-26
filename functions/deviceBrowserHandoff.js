import { createHash, randomBytes } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";

export const BROWSER_HANDOFF_TTL_MS = 60 * 1000;

export function generateBrowserHandoffTicket() {
  return randomBytes(32).toString("base64url");
}

export function hashBrowserHandoffTicket(ticket) {
  return createHash("sha256").update(String(ticket ?? ""), "utf8").digest("hex");
}

export function browserHandoffTicketMatches(ticket, hash) {
  if (!ticket || !hash) return false;
  return hashBrowserHandoffTicket(ticket) === String(hash);
}

export function buildDeviceLaunchUrl(baseUrl, { deviceId, ticket }) {
  const trimmed = String(baseUrl ?? "").trim();
  const root = trimmed
    || "https://voiceiotwaiter.web.app/device/";
  try {
    const withScheme = root.includes("://") ? root : `https://${root}`;
    const url = new URL(withScheme.endsWith("/") || withScheme.includes("?") ? withScheme : `${withScheme}/`);
    // Normalize to /device/ path when only origin was provided.
    if (!url.pathname.includes("device")) {
      url.pathname = "/device/";
    }
    url.searchParams.set("deviceId", String(deviceId));
    url.searchParams.set("handoff", String(ticket));
    url.searchParams.set("heartbeat", "shell");
    return url.toString();
  } catch {
    const base = root.replace(/\/+$/, "");
    return `${base}/?deviceId=${encodeURIComponent(deviceId)}&handoff=${encodeURIComponent(ticket)}&heartbeat=shell`;
  }
}

export function createDeviceBrowserHandoffHandlers({ db, auth = getAuth() }) {
  async function createDeviceBrowserHandoff(input, callerUid) {
    if (!callerUid) {
      const err = new Error("A paired device identity is required.");
      err.code = "unauthenticated";
      throw err;
    }
    const deviceId = String(input.deviceId ?? "").trim();
    const launchBaseUrl = String(input.launchBaseUrl ?? "").trim().slice(0, 256);
    if (!deviceId) {
      const err = new Error("deviceId is required.");
      err.code = "invalid-argument";
      throw err;
    }

    const deviceRef = db.collection("devices").doc(deviceId);
    const deviceSnap = await deviceRef.get();
    if (!deviceSnap.exists) {
      const err = new Error("Device not found.");
      err.code = "not-found";
      throw err;
    }
    const device = deviceSnap.data();
    if (device.enabled === false) {
      const err = new Error("This device is disabled.");
      err.code = "failed-precondition";
      throw err;
    }
    if (String(device.authUid ?? "") !== callerUid) {
      const err = new Error("This credential is not bound to the requested device.");
      err.code = "permission-denied";
      throw err;
    }

    const ticket = generateBrowserHandoffTicket();
    const ticketHash = hashBrowserHandoffTicket(ticket);
    const now = Timestamp.now();
    const expiresAt = Timestamp.fromMillis(now.toMillis() + BROWSER_HANDOFF_TTL_MS);
    // Doc id = hash so redeem is a single get (no composite index) and the raw ticket is never stored.
    const handoffRef = db.collection("deviceBrowserHandoffs").doc(ticketHash);
    await handoffRef.set({
      deviceId,
      authUid: callerUid,
      status: "OPEN",
      usedAt: null,
      createdAt: now,
      expiresAt,
    });

    return {
      handoffId: handoffRef.id,
      ticket,
      deviceId,
      expiresAt: expiresAt.toDate().toISOString(),
      ttlSeconds: Math.floor(BROWSER_HANDOFF_TTL_MS / 1000),
      launchUrl: buildDeviceLaunchUrl(launchBaseUrl || "https://voiceiotwaiter.web.app/device/", {
        deviceId,
        ticket,
      }),
    };
  }

  async function redeemDeviceBrowserHandoff(input) {
    const ticket = String(input.ticket ?? "").trim();
    if (!ticket || ticket.length < 20) {
      const err = new Error("Invalid handoff ticket.");
      err.code = "invalid-argument";
      throw err;
    }
    const ticketHash = hashBrowserHandoffTicket(ticket);
    const handoffRef = db.collection("deviceBrowserHandoffs").doc(ticketHash);
    const docSnap = await handoffRef.get();
    if (!docSnap.exists) {
      const err = new Error("Handoff ticket not found or already used.");
      err.code = "not-found";
      throw err;
    }
    const data = docSnap.data();
    if (String(data.status) !== "OPEN") {
      const err = new Error("Handoff ticket already redeemed.");
      err.code = "failed-precondition";
      throw err;
    }
    const expiresMs = data.expiresAt?.toMillis?.() ?? 0;
    if (!expiresMs || expiresMs <= Date.now()) {
      await handoffRef.set({ status: "EXPIRED" }, { merge: true });
      const err = new Error("Handoff ticket expired. Ask the device shell to mint a new launch URL.");
      err.code = "failed-precondition";
      throw err;
    }

    const deviceId = String(data.deviceId ?? "");
    const authUid = String(data.authUid ?? "");
    const deviceSnap = await db.collection("devices").doc(deviceId).get();
    if (!deviceSnap.exists) {
      const err = new Error("Device not found.");
      err.code = "not-found";
      throw err;
    }
    const device = deviceSnap.data();
    if (device.enabled === false) {
      const err = new Error("This device is disabled.");
      err.code = "failed-precondition";
      throw err;
    }
    if (String(device.authUid ?? "") !== authUid) {
      const err = new Error("Device pairing changed. Return to QR enrollment.");
      err.code = "failed-precondition";
      throw err;
    }

    // Consume before minting so concurrent redeems cannot both succeed.
    const consumed = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(handoffRef);
      if (!fresh.exists || String(fresh.data().status) !== "OPEN") return false;
      tx.update(handoffRef, {
        status: "REDEEMED",
        usedAt: FieldValue.serverTimestamp(),
      });
      return true;
    });
    if (!consumed) {
      const err = new Error("Handoff ticket already redeemed.");
      err.code = "failed-precondition";
      throw err;
    }

    try {
      await auth.updateUser(authUid, { disabled: false });
    } catch {
      // createCustomToken will fail if the user is gone
    }
    const customToken = await auth.createCustomToken(authUid, {
      role: "DEVICE",
      deviceId,
      handoff: true,
    });

    return {
      customToken,
      deviceId,
      publicId: String(device.publicId ?? deviceId),
      restaurantId: String(device.restaurantId ?? ""),
      branchId: String(device.branchId ?? ""),
      tableId: String(device.tableId ?? ""),
      tableLabel: String(device.tableLabel ?? ""),
      name: String(device.name ?? ""),
      language: String(device.language ?? "he"),
      volume: Number(device.volume ?? 70),
      configVersion: Number(device.configVersion ?? 1),
      type: device.type === "PHYSICAL" ? "PHYSICAL" : "VIRTUAL",
    };
  }

  return { createDeviceBrowserHandoff, redeemDeviceBrowserHandoff };
}

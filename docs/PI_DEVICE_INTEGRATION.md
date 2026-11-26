# Gaia Pi ↔ platform integration (for Yonatan)

Copy this to the Pi agent. Target project: **`voiceiotwaiter`**. Region for callables: **`europe-west1`**.

Manager Console (phone/tablet):  
`https://voiceiotwaiter.web.app/manager/`  
(or `https://voiceiotwaiter.firebaseapp.com/manager/`)

Full contract: `docs/DEVICE_CONTRACT.md`.

---

## Firebase web config (device app)

Use the same web app config as the platform (share out of band if rotated). Required fields:

- `apiKey`, `authDomain`, `projectId` (`voiceiotwaiter`), `storageBucket`, `messagingSenderId`, `appId`

Initialize **one** Firebase app on the Pi (not the manager console named app).

Connect **production** Firebase (do **not** point at the laptop emulator unless you are doing a LAN lab test).

---

## Unpaired boot → QR pairing

### 1. Create a claim (no staff login, no long-lived AI keys)

Callable: **`createDevicePairingClaim`**

```js
import { initializeApp } from "firebase/app";
import { getFunctions, httpsCallable } from "firebase/functions";

const app = initializeApp(firebaseConfig);
const functions = getFunctions(app, "europe-west1");

const createClaim = httpsCallable(functions, "createDevicePairingClaim");
const { data } = await createClaim({
  // Public Manager URL so the QR opens the pair screen on a phone
  qrBaseUrl: "https://voiceiotwaiter.web.app/manager/",
  // Optional
  hardwareId: "<stable-pi-serial-or-machine-id>",
  displayName: "Gaia lab unit",
});

// data = {
//   code: "AB12CD",           // short code / QR content uses this
//   claimSecret: "<secret>",  // NEVER put in the QR — store only on device
//   expiresAt: "ISO-8601",
//   qrUrl: "https://voiceiotwaiter.web.app/manager/?pair=AB12CD",
//   ttlSeconds: 600
// }
```

**Show on the circular UI**

- Prefer a QR encoding `data.qrUrl`
- Also show `data.code` as text (fallback if camera scan fails)
- Keep `data.claimSecret` in secure local storage only
- Refresh: if the claim expires (10 minutes) or staff never claims, call `createDevicePairingClaim` again and replace the QR

App Check is **not** required for this callable (pilot bootstrap).

### 2. Staff side (Danit / restaurant owner)

1. Open Manager on phone → log in as Platform Admin or Restaurant Owner  
2. Scan QR **or** Devices → **Pair physical device (QR)** → enter code  
3. Choose restaurant → branch → table → optional name → **Confirm pairing**

That creates a `PHYSICAL` device, binds Auth, marks the claim `CLAIMED`.

### 3. Complete pairing on the Pi

Poll every 2–3s (or retry on a button) until success:

Callable: **`completeDevicePairing`**

```js
import { getAuth, signInWithCustomToken } from "firebase/auth";

const complete = httpsCallable(functions, "completeDevicePairing");

async function tryComplete(code, claimSecret) {
  const { data } = await complete({ code, claimSecret });
  // data.customToken, data.deviceId, data.restaurantId, data.branchId,
  // data.tableId, data.tableLabel, data.name, data.language, data.volume, data.configVersion

  const auth = getAuth(app);
  await signInWithCustomToken(auth, data.customToken);
  // Persist Auth (IndexedDB / secure file). Reuse on reboot — do not create a new claim if still paired.

  return data;
}
```

Expected errors:

| Message / code | Meaning |
|----------------|---------|
| not claimed yet | Staff has not confirmed — keep showing QR |
| expired / no longer open | Mint a new claim |
| already unpaired / missing device | Staff must **Unpair**; to re-pair the **same** hardware also **Remove** the device from Devices, then scan a **new** QR |
| already registered (`hardwareId`) | Same Pi is still in Devices — staff must **Remove** it before a new claim |
| table already has a device | Choose a free table, or reassign/remove the existing device first |
| invalid pairing secret | Wrong `claimSecret` for this `code` |

Calling `completeDevicePairing` again with the same `code` + `claimSecret` after a successful claim **re-mints** a custom token (safe retry if the first response was lost).

App Check is **not** required for this callable (pilot).

---

## After pairing — hosted guest UI (required)

Do **not** ship a locally installed guest UI for production path. After pairing:

1. Keep durable Auth credentials in the **Pi shell** only.
2. Call **`createDeviceBrowserHandoff`** → open `launchUrl` in Chromium.
3. Hosted UI at `https://voiceiotwaiter.web.app/device/` redeems the ticket and runs the platform Gaia experience.

Full handoff contract: **`docs/HOSTED_DEVICE_UI.md`**.

## After pairing — runtime

Identity = Firebase Auth uid bound as `devices/{deviceId}.authUid`.  
**Never** use IP as identity. **Never** store staff passwords or `GEMINI_API_KEY` / `OPENAI_API_KEY` on the Pi.  
Shell owns heartbeats when using the handoff URL (`heartbeat=shell`).

### Config push

```js
import { doc, onSnapshot } from "firebase/firestore";

onSnapshot(doc(db, "devices", deviceId), (snap) => {
  const d = snap.data();
  // Apply: restaurantId, branchId, tableId, tableLabel, language, volume,
  //        configVersion, enabled, lastCommand, lastCommandAt
  // If tableId / configVersion changes → restart conversation context for the new table
  // If enabled === false or authUid cleared → return to QR enrollment
});
```

### Heartbeat (≤ every 60s while running)

```js
import { doc, updateDoc, serverTimestamp } from "firebase/firestore";

await updateDoc(doc(db, "devices", deviceId), {
  status: "ONLINE",
  lastSeenAt: serverTimestamp(),
});
```

Manager shows **Online** when `enabled` and `lastSeenAt` within ~90s.

### Guest conversation (same as virtual simulator)

```js
// 1) createConversationSession({ restaurantId, branchId, tableId, deviceId, deviceAuthUid: auth.currentUser.uid, channel, language })
// 2) appendGuestConversationMessage({ sessionId, deviceId, content, clientMessageId })
// 3) processGuestAgentTurn({ sessionId, messageId })  // callable, europe-west1
```

Live voice (optional): `createRealtimeClientSecret({ sessionId, mode: "NATIVE_LIVE" })` then `executeRealtimeVoiceTool`.

**App Check:** not required on device guest/voice callables for the physical-device pilot.  
Trust is the paired Firebase Auth uid plus server ownership checks (`assertDeviceCallerOwnsSession`).  
Manager Console staff callables still use App Check (reCAPTCHA Enterprise).  
Do **not** register a new App Check debug token for every Pi — that does not scale.

### Orders / service requests

No separate service-request REST API. Floor needs are menu items under category **בקשת שירות** (price 0) via the agent (`ADD_ITEM`). Menu catalog is **not** readable directly from the device; use agent / Live tools.

---

## Reassign / unpair (platform)

- **Reassign table** in Manager → Pi keeps the same Auth; config snapshot updates `tableId` / `configVersion`  
- **Unpair** → `authUid` cleared, Auth user disabled → Pi must show QR again and run a **new** claim

---

## Minimal success checklist (one physical device)

1. Pi shows QR from `createDevicePairingClaim`  
2. Phone Manager pairs code → table  
3. Pi `completeDevicePairing` + custom token sign-in  
4. Heartbeats → Manager **Online** from another computer  
5. Guest text turn under that table appears in Conversations  
6. Reassign table → Pi picks up new assignment without new QR  
7. Unpair → Pi returns to QR; old credentials cannot access the device  

---

## Do not use

- Staff email/password on the device  
- Putting `claimSecret` inside the QR  
- Emulator hosts (`127.0.0.1:8080` / `:5001`) unless both sides agree on a LAN lab setup  

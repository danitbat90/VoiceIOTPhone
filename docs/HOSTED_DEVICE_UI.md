# Hosted Gaia UI for physical devices

Contract for the Pi shell + platform hosted guest UI (`/device/`).

**Hosting URL:** `https://voiceiotwaiter.web.app/device/`  
**Region:** `europe-west1` · **Project:** `voiceiotwaiter`

---

## Runtime ownership (agreed)

| Owner | Responsibilities |
|-------|------------------|
| **Pi shell** | Durable Firebase credentials (refresh), QR pairing / revoke recovery, **heartbeat**, launching Chromium with a handoff URL, local setup UI when hosted UI cannot load |
| **Hosted `/device/` UI** | Guest sessions, live voice, menu/order/service UX, applying guest-facing config from `devices/{deviceId}` snapshot |
| **Shared identity** | Same `deviceId` + Auth `uid` (`devices.authUid`). No second enrollment. |

When `heartbeat=shell` is on the launch URL, the hosted UI **does not** call `markDeviceSeen` (avoids competing heartbeats).

---

## Auth handoff (no refresh tokens in the browser URL)

### Sequence

1. Pi shell is already signed in as the paired device (from `completeDevicePairing`).
2. Shell calls **`createDeviceBrowserHandoff`** with its ID token.
3. Backend verifies `auth.uid === devices/{deviceId}.authUid` and `enabled`.
4. Returns a **one-time ticket** (60s TTL) + `launchUrl`.
5. Chromium opens `launchUrl` (ticket in query once).
6. Hosted UI calls **`redeemDeviceBrowserHandoff({ ticket })`** (unauthenticated callable).
7. Backend consumes the ticket (single-use), returns **customToken** for the **same** `authUid`.
8. UI `signInWithCustomToken`, strips `handoff` from the URL via `history.replaceState`, loads guest UI.
9. Shell keeps durable refresh credentials; browser only ever sees short-lived custom tokens.

### Callables

#### `createDeviceBrowserHandoff`

Auth: paired device. App Check: off.

**Request**
```json
{
  "deviceId": "<firestore-device-id>",
  "launchBaseUrl": "https://voiceiotwaiter.web.app/device/"
}
```

**Response**
```json
{
  "handoffId": "<hash-doc-id>",
  "ticket": "<high-entropy-secret>",
  "deviceId": "...",
  "expiresAt": "ISO-8601",
  "ttlSeconds": 60,
  "launchUrl": "https://voiceiotwaiter.web.app/device/?deviceId=...&handoff=...&heartbeat=shell"
}
```

**Errors:** `unauthenticated`, `permission-denied` (uid mismatch), `failed-precondition` (disabled), `not-found`.

#### `redeemDeviceBrowserHandoff`

Auth: none. App Check: off.

**Request**
```json
{ "ticket": "<ticket-from-launchUrl>" }
```

**Response**
```json
{
  "customToken": "...",
  "deviceId": "...",
  "publicId": "...",
  "restaurantId": "...",
  "branchId": "...",
  "tableId": "...",
  "tableLabel": "...",
  "name": "...",
  "language": "he",
  "volume": 70,
  "configVersion": 1,
  "type": "PHYSICAL"
}
```

**Errors:** `invalid-argument`, `not-found`, `failed-precondition` (expired / already redeemed / unpaired).

### Security

| Property | Behavior |
|----------|----------|
| Expiry | 60 seconds |
| Replay | Ticket doc status → `REDEEMED` in a transaction before minting token |
| Storage | Only SHA-256 of ticket stored (`deviceBrowserHandoffs/{hash}`); raw ticket never persisted |
| Client rules | Collection denied to all clients |
| Not in URL | Refresh tokens, staff passwords, AI keys |

**Recovery:** if redeem fails/expires, shell mints a **new** handoff and reloads Chromium. Do not reuse a spent ticket.

---

## Shell ↔ hosted UI events (no credential endpoint)

Optional loopback notifier. Launch with  
`&shellEvents=http://127.0.0.1:17321/event`  
or set `VITE_GAIA_SHELL_EVENT_URL` at build time.

Hosted UI POSTs JSON (no secrets):

| `type` | When |
|--------|------|
| `HOSTED_UI_READY` | Guest UI bound to device |
| `NETWORK_OFFLINE` / `NETWORK_ONLINE` | Browser connectivity |
| `TABLE_REASSIGNED` | `tableId` changed on device doc |
| `DEVICE_REVOKED` | `authUid` cleared / unpaired |
| `DEVICE_DISABLED` | `enabled === false` |

Shell should return to QR on `DEVICE_REVOKED`. Keep local setup UI when Chromium cannot load hosting.

---

## Central UI updates

- Guest UI is Firebase Hosting under `/device/` — deploy hosting to ship design/behavior changes.
- `index.html` / `/device/` are served with **no-cache** headers so devices pick up new entry HTML.
- Hashed JS/CSS remain long-cache; new deploys change hashes via the fresh HTML.
- **Between conversations** (or on shell schedule), reload Chromium on the latest handoff URL to guarantee a fresh bundle. Do **not** reload mid-active conversation (`CONVERSATION_ACTIVE` can be extended later).

No local guest-UI install on the Pi.

---

## Reassignment / revoke / network

| Event | Hosted UI | Shell |
|-------|-----------|-------|
| Network loss | Shows error; fires `NETWORK_OFFLINE` | May show recovery chrome; keep credentials |
| Table reassignment | Clears guest conversation context; continues on new table | Receives `TABLE_REASSIGNED` |
| Unpair / revoke | Stops ready state; fires `DEVICE_REVOKED` | Return to QR pairing |
| Hosted UI unreachable | — | Show local setup/recovery screen |

---

## Acceptance checklist

1. Pair Pi → Online in Manager.  
2. Shell calls `createDeviceBrowserHandoff` → opens `launchUrl`.  
3. Hosted Gaia loads **without** staff login / new anonymous enroll.  
4. Live voice / guest turn under the assigned table.  
5. Deploy a visible Hosting change → reload between conversations → Pi shows it without reinstall.  
6. Reboot Pi → new handoff → same device identity.  
7. Kill network → recovery → reconnect.  
8. Reassign table → old conversation cleared; new table context.  
9. Unpair → shell QR; hosted UI stops.

---

## Pi launch sketch

```js
const createHandoff = httpsCallable(functions, "createDeviceBrowserHandoff");
const { data } = await createHandoff({
  deviceId,
  launchBaseUrl: "https://voiceiotwaiter.web.app/device/",
});
// Open data.launchUrl in Chromium (kiosk). Keep refresh token only in the shell process.
```

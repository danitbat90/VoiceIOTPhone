# Device contract — virtual simulator & physical Gaia (Pi)

Shared contract for the Manager Console (platform) and tabletop devices.
Physical Raspberry Pi clients and the browser device simulator both target this surface.

**Secrets** (Firebase API keys for client apps, App Check debug tokens, pairing claim secrets) are shared out of band — never committed.

---

## Identity principles

| Rule | Detail |
|------|--------|
| Device identity | Firestore `devices/{deviceId}` + bound Firebase Auth `uid` (`authUid`) |
| Not identity | IP address, local hostname, or staff login |
| One table ↔ one device | A table may have at most one virtual or physical device; assignment/create/claim/reassign reject occupied tables |
| One physical hardware | `hardwareId` appears on at most one `devices/{id}`; remove the device before pairing the same Pi again |
| AI keys | Never on device — only ephemeral secrets from callables |
| Staff credentials | Never on device |

---

## Device document

Path: `devices/{deviceId}`

| Field | Notes |
|-------|--------|
| `publicId` | Human-facing short id (`virtual-…` / `gaia-…`) |
| `name` | Optional display name (physical devices) |
| `type` | `VIRTUAL` \| `PHYSICAL` |
| `hardwareId` | Optional stable Pi serial/machine id (PHYSICAL); unique across devices |
| `restaurantId`, `branchId`, `tableId`, `tableLabel` | Assignment (source of truth); `tableId` unique across devices |
| `enabled`, `status`, `lastSeenAt` | Enable + soft online |
| `language`, `volume`, `configVersion` | Guest config |
| `lastCommand`, `lastCommandAt` | Coarse commands (`NONE` \| `TEST` \| `RESET`) until command-ack subcollection lands |
| `authUid` | Paired Firebase Auth uid; `null` when unpaired |

**Online (Manager UI):** `enabled` and `lastSeenAt` within 90 seconds.  
This is **not** the same as command delivered or executed.

Devices may update **only** `{ status: "ONLINE", lastSeenAt }` (heartbeat). All other writes are staff or Admin SDK callables.

---

## Virtual device pairing (existing)

1. Admin/Owner creates a `VIRTUAL` device bound to a table.
2. Opens `/device/?deviceId=…` (simulator).
3. Simulator signs in with **Anonymous Auth** (device-scoped Firebase app).
4. Writes `devices/{deviceId}/enrollments/{uid}` with `PENDING`.
5. Admin/Owner approves → `authUid` set atomically.
6. Unpair clears `authUid` and deletes the enrollment doc.

See `docs/PHASE1_DEVICE_AUTH_HARDENING.md`.

---

## Physical device pairing (QR claim)

Vision: unpaired Pi shows a QR; Admin/Owner opens the Manager Console on a phone/tablet, scans (or pastes the code), assigns restaurant → branch → table, confirms.

### Sequence

```text
Pi (unpaired)
  → createDevicePairingClaim  →  { code, claimSecret, expiresAt, qrUrl }
  → display QR for qrUrl (claimSecret stays on device only)

Phone Manager Console (?pair=CODE or Devices → Pair)
  → lookupDevicePairingClaim(code)
  → claimPhysicalDevice({ code, restaurantId, branchId, tableId, name? })

Pi
  → completeDevicePairing({ code, claimSecret })  →  { customToken, deviceId, …assignment }
  → signInWithCustomToken(customToken); persist Auth refresh locally
  → subscribe devices/{deviceId}; heartbeat; open guest session
```

### Claim document (Admin SDK only)

Path: `devicePairingClaims/{code}`

Clients **cannot** read/write this collection (Firestore rules deny). All access is via callables.

| Field | Notes |
|-------|--------|
| `code` | Short uppercase code (QR / deep link) |
| `claimSecretHash` | SHA-256 of device-only secret |
| `status` | `OPEN` → `CLAIMED` → `COMPLETED` (or `EXPIRED` / `REVOKED`) |
| `expiresAt` | Short TTL (default 10 minutes) |
| `deviceId`, `authUid` | Set when staff claims |
| `restaurantId`, `branchId`, `tableId` | Copied at claim time |
| `claimedBy`, `claimedAt`, `completedAt` | Audit |

### QR payload

```text
https://<host>/manager/?pair=<CODE>
```

Local Vite: `http://<lan-host>:5174/?pair=<CODE>`.

Do **not** put `claimSecret` in the QR.

### Callables (region `europe-west1`)

| Callable | Auth | Purpose |
|----------|------|---------|
| `createDevicePairingClaim` | None (App Check **off**) | Pi starts unpaired enrollment |
| `lookupDevicePairingClaim` | Staff (+ App Check) | Safe status for console UI |
| `claimPhysicalDevice` | Admin / Owner (+ App Check) | Bind claim → new `PHYSICAL` device + table |
| `completeDevicePairing` | None + `claimSecret` (App Check **off**) | Pi receives one-time custom token |
| `processGuestAgentTurn` / `createRealtimeClientSecret` / `executeRealtimeVoiceTool` | Paired device Auth (App Check **off** — ownership enforced in function) | Guest text + live voice |
| `reassignManagedDevice` | Admin / Owner | Change restaurant/branch/table; bump `configVersion` |
| `revokeDevicePairing` | Admin / Owner | Clear `authUid`, disable device Auth user |

Assignment changes are **callable / Admin SDK only**. Client rules still treat restaurant/branch/table as immutable for direct updates.

---

## After pairing — runtime API

Same as the virtual simulator (`apps/device-simulator`):

1. **Config push** — `onSnapshot(devices/{deviceId})`; apply assignment + `language` / `volume` / `configVersion` / `enabled` / `lastCommand`.
2. **Heartbeat** — ≤60s: `markDeviceSeen` → `ONLINE` + `lastSeenAt`.
3. **Conversation** — `createConversationSession` with `deviceId` + `deviceAuthUid`.
4. **Guest text** — `appendGuestConversationMessage` (+ optional `clientMessageId` idempotency) → `processGuestAgentTurn`.
5. **Live voice** — `createRealtimeClientSecret({ mode: "NATIVE_LIVE" })`, `executeRealtimeVoiceTool` (read-only tools only).
6. **Orders / service** — via agent tools / menu category `בקשת שירות` (price 0). No separate Firebase service-request collection. Devices do not write menu catalogs directly.

---

## Revocation & replacement

1. Staff **Unpair** / `revokeDevicePairing` → device loses operational access.
2. Staff **Remove** (Devices tab, admin/owner only) → for paired `PHYSICAL` devices runs `revokeDevicePairing` with `disable: true`, then deletes `devices/{deviceId}` and enrollment subdocs via client `deleteManagedDevice` (Firestore rules already allow owner/admin delete). Historical conversations may still reference the removed `deviceId`. **Remove is required before the same `hardwareId` can create a new pairing claim.**
3. Pi detects unpaired/disabled → return to QR enrollment screen.
4. New claim code → new hardware, or the same hardware only after Remove; table must be free (no other device).
5. Reassigning table **does not** require a new QR; Pi keeps Auth identity and applies the new config snapshot. Target table must not already have another device.

---

## Prototype test checklist

1. Seed/test restaurant with at least one active branch + table.
2. Pi (or a claim-client stub) creates a claim and shows QR / code.
3. From another machine, open Manager → pair with code → assign table → confirm.
4. Pi completes pairing, heartbeats; Manager shows **Online**.
5. Guest turn under that table; Conversations panel shows the session.
6. Reassign device to another table; Pi picks up new `tableId` / `configVersion`.
7. Revoke; Pi returns to QR; credentials no longer access the old device doc.
8. Second device on another table: no cross-table conversation or order leakage.

---

## Reference code

| Area | Path |
|------|------|
| Types / client helpers | `packages/firebase-data` |
| Simulator lifecycle | `apps/device-simulator/src/App.tsx` |
| Pair UI | `apps/manager-console` (`?pair=` + Devices) |
| Rules | `firestore.rules` (`devices`, enrollments; claims denied) |
| Callables | `functions/devicePairing.js`, `functions/index.js` |
| Security tests | `tests/firebase/firestore.rules.test.ts` |

Pi implementation handoff: `docs/PI_DEVICE_INTEGRATION.md`.  
Hosted guest UI + browser ticket exchange: `docs/HOSTED_DEVICE_UI.md`.

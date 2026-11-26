# Phase 1 Device Authentication Hardening

## Problem fixed

The virtual table device previously reused the signed-in Admin/Owner Firebase Auth session. That meant the simulator inherited broad staff permissions and was not a realistic security model for a physical restaurant device.

## New flow

1. The manager console and device simulator use separate named Firebase app instances.
2. On first launch, the device simulator signs in with Firebase Anonymous Authentication.
3. The device writes only its own pairing request at `devices/{deviceId}/enrollments/{authUid}`.
4. Before approval, Firestore denies the anonymous identity access to the device document and operational collections.
5. An Admin or Restaurant Owner sees the pending request in **Devices** and approves or rejects it.
6. Approval atomically writes the anonymous UID to `devices/{deviceId}.authUid` and marks the enrollment approved.
7. Firestore then allows that UID to:
   - read only its bound device;
   - update only `status` and `lastSeenAt` on that device;
   - create/read service requests whose `deviceId`, restaurant, branch, and table match the bound device;
   - create the initial immutable request-history entry.
8. The manager can unpair a device, which clears `authUid` and removes the approved enrollment document.

## Firebase setup change

Enable **Anonymous** as an Authentication sign-in provider in addition to Email/Password.

## Verification

Security tests were extended for:
- denial before pairing;
- owner-approved pairing;
- cross-device read denial;
- heartbeat allowed after pairing;
- device configuration mutation denied;
- service-request creation allowed only for the bound device.

TypeScript/TSX syntax for the modified files was verified with the TypeScript compiler API. Run the normal workspace and Firestore-emulator test commands before deployment.

## Production hardening after the pilot

The approval flow prevents anonymous identities from becoming trusted without staff action. Web clients now use Firebase App Check and callable Functions enforce it outside the emulator.

Physical Gaia devices use QR claim pairing with backend-issued custom tokens. See `docs/DEVICE_CONTRACT.md`.

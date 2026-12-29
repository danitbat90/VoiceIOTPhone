import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import {
  cancelStaffInvite,
  changeStaffRole,
  createStaffInvite,
  listRestaurantStaff,
  listStaffInvites,
  previewStaffInvite,
  redeemStaffInvite,
  resendStaffInvite,
  setStaffActive,
} from "./staffAccounts.js";

const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (emulator && !getApps().length) initializeApp({ projectId: "demo-voice-iot-waiter" });

function authAdmin() {
  const users = new Map();
  return {
    users,
    async createUser({ email, displayName }) {
      if ([...users.values()].some((user) => user.email === email)) {
        const error = new Error("exists");
        error.code = "auth/email-already-exists";
        throw error;
      }
      const uid = randomUUID();
      users.set(uid, { email, displayName });
      return { uid };
    },
    async deleteUser(uid) {
      users.delete(uid);
    },
  };
}

async function seedRestaurant(db) {
  const restaurantId = randomUUID();
  const branchId = randomUUID();
  const ownerUid = randomUUID();
  const otherOwnerUid = randomUUID();
  await Promise.all([
    db.collection("restaurants").doc(restaurantId).set({ name: "Harbor", active: true, ownerIds: [ownerUid] }),
    db.collection("branches").doc(branchId).set({ restaurantId, active: true, name: "Port" }),
    db.collection("users").doc(ownerUid).set({
      role: "RESTAURANT_OWNER", active: true, restaurantIds: [restaurantId], restaurantId: null, branchId: null,
      email: `${ownerUid}@example.com`, displayName: "Owner",
    }),
    db.collection("users").doc(otherOwnerUid).set({
      role: "RESTAURANT_OWNER", active: true, restaurantIds: [randomUUID()], restaurantId: null, branchId: null,
      email: `${otherOwnerUid}@example.com`, displayName: "Other",
    }),
  ]);
  return {
    restaurantId,
    branchId,
    owner: { uid: ownerUid, token: { firebase: { sign_in_provider: "password" } } },
    stranger: { uid: otherOwnerUid, token: { firebase: { sign_in_provider: "password" } } },
  };
}

test("staff invitations stay pending until redeemed and reject cancelled or foreign callers", { skip: !emulator }, async () => {
  const db = getFirestore();
  const auth = authAdmin();
  const scope = await seedRestaurant(db);
  await assert.rejects(
    createStaffInvite(db, scope.stranger, {
      restaurantId: scope.restaurantId, role: "SHIFT_MANAGER", email: "manager@example.com",
      displayName: "Noa", branchId: scope.branchId,
    }),
    { code: "permission-denied" },
  );

  const created = await createStaffInvite(db, scope.owner, {
    restaurantId: scope.restaurantId, role: "SHIFT_MANAGER", email: "manager@example.com",
    displayName: "Noa", branchId: scope.branchId,
  });
  assert.equal(typeof created.token, "string");
  assert.equal(created.token.length, 64);
  const listed = await listStaffInvites(db, scope.owner, { restaurantId: scope.restaurantId });
  assert.equal(listed.invites.length, 1);
  assert.equal(listed.invites[0].email, "manager@example.com");
  assert.equal("token" in listed.invites[0], false);

  const preview = await previewStaffInvite(db, { token: created.token });
  assert.equal(preview.email, "manager@example.com");
  assert.equal(preview.restaurantName, "Harbor");

  const resent = await resendStaffInvite(db, scope.owner, { restaurantId: scope.restaurantId, inviteId: created.inviteId });
  await assert.rejects(previewStaffInvite(db, { token: created.token }), { code: "failed-precondition" });
  await redeemStaffInvite(db, auth, { token: resent.token, password: "invitee-pass-12", displayName: "Noa Levi" });
  const profile = (await db.collection("users").doc([...auth.users.keys()][0]).get()).data();
  assert.equal(profile.role, "SHIFT_MANAGER");
  assert.equal(profile.branchId, scope.branchId);
  assert.equal(profile.email, "manager@example.com");
  await assert.rejects(redeemStaffInvite(db, auth, { token: resent.token, password: "invitee-pass-12", displayName: "Noa" }), { code: "failed-precondition" });

  const second = await createStaffInvite(db, scope.owner, {
    restaurantId: scope.restaurantId, role: "RESTAURANT_OWNER", email: "owner2@example.com", displayName: "Dana",
  });
  await cancelStaffInvite(db, scope.owner, { restaurantId: scope.restaurantId, inviteId: second.inviteId });
  await assert.rejects(redeemStaffInvite(db, auth, { token: second.token, password: "invitee-pass-12", displayName: "Dana" }), { code: "failed-precondition" });
});

test("the last active owner cannot be deactivated or demoted", { skip: !emulator }, async () => {
  const db = getFirestore();
  const scope = await seedRestaurant(db);
  await assert.rejects(
    setStaffActive(db, scope.owner, { restaurantId: scope.restaurantId, uid: scope.owner.uid, active: false }),
    { code: "failed-precondition" },
  );
  await assert.rejects(
    changeStaffRole(db, scope.owner, { restaurantId: scope.restaurantId, uid: scope.owner.uid, role: "SHIFT_MANAGER", branchId: scope.branchId }),
    { code: "failed-precondition" },
  );

  const secondOwner = randomUUID();
  await db.collection("users").doc(secondOwner).set({
    role: "RESTAURANT_OWNER", active: true, restaurantIds: [scope.restaurantId], restaurantId: null, branchId: null,
    email: "second@example.com", displayName: "Second",
  });
  await setStaffActive(db, scope.owner, { restaurantId: scope.restaurantId, uid: secondOwner, active: false });
  assert.equal((await db.collection("users").doc(secondOwner).get()).data().active, false);
  const audits = await db.collection("auditLogs").where("restaurantId", "==", scope.restaurantId).get();
  assert.equal(audits.docs.some((doc) => doc.data().action === "STAFF_DEACTIVATED" && doc.data().detail?.uid === secondOwner), true);
});

test("owners can list restaurant staff and strangers cannot", { skip: !emulator }, async () => {
  const db = getFirestore();
  const scope = await seedRestaurant(db);
  const listed = await listRestaurantStaff(db, scope.owner, { restaurantId: scope.restaurantId });
  assert.equal(listed.users.some((user) => user.uid === scope.owner.uid && user.role === "RESTAURANT_OWNER"), true);
  assert.equal(listed.users.some((user) => user.uid === scope.stranger.uid), false);
  await assert.rejects(
    listRestaurantStaff(db, scope.stranger, { restaurantId: scope.restaurantId }),
    { code: "permission-denied" },
  );
});

test("expired invitations cannot be previewed", { skip: !emulator }, async () => {
  const db = getFirestore();
  const scope = await seedRestaurant(db);
  const created = await createStaffInvite(db, scope.owner, {
    restaurantId: scope.restaurantId, role: "SHIFT_MANAGER", email: "late@example.com",
    displayName: "Late", branchId: scope.branchId,
  });
  await db.collection("staffInvites").doc(created.inviteId).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
  await assert.rejects(previewStaffInvite(db, { token: created.token }), { code: "failed-precondition" });
});

for (const legacy of [true, false]) {
  test(`IMP-01 scopes changes to one restaurant for ${legacy ? "legacy" : "membership"} owners`, { skip: !emulator }, async () => {
    const db = getFirestore();
    const a = await seedRestaurant(db);
    const b = await seedRestaurant(db);
    const uid = b.owner.uid;
    const ref = db.collection("users").doc(uid);
    const ids = [a.restaurantId, b.restaurantId];
    const owner = { role: "RESTAURANT_OWNER", active: true, branchId: null };
    await ref.update(legacy ? { restaurantIds: ids } : {
      membershipRestaurantIds: ids, restaurantIds: ids,
      memberships: Object.fromEntries(ids.map((id) => [id, { ...owner, restaurantId: id }])),
    });
    const target = { restaurantId: a.restaurantId, uid };
    const list = async (scope) => (await listRestaurantStaff(db, scope.owner, scope)).users.find((row) => row.uid === uid);
    assert.deepEqual((await list(a)).restaurantIds, [a.restaurantId]);
    await assert.rejects(setStaffActive(db, a.owner, { ...target, restaurantId: b.restaurantId, active: false }), { code: "permission-denied" });
    await setStaffActive(db, a.owner, { ...target, active: false });
    assert.equal((await list(a)).active, false);
    assert.equal((await list(b)).active, true);
    await setStaffActive(db, a.owner, { ...target, active: true });
    await changeStaffRole(db, a.owner, { ...target, role: "SHIFT_MANAGER", branchId: a.branchId });
    assert.equal((await list(a)).role, "SHIFT_MANAGER");
    assert.equal((await list(b)).role, "RESTAURANT_OWNER");
    assert.equal((await list(b)).active, true);
    await assert.rejects(setStaffActive(db, b.owner, { restaurantId: b.restaurantId, uid, active: false }), { code: "failed-precondition" });
  });
}

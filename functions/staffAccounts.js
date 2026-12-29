import { createHash, randomBytes } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { TableSessionError } from "./tableSession.js";
import { hasStaffMemberships, staffMembership, staffMembershipFields, staffMemberships, staffProfileFor } from "./staffMemberships.js";

function fail(code, message) { throw new TableSessionError(code, message); }

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STAFF_ROLES = ["RESTAURANT_OWNER", "SHIFT_MANAGER"];
const digest = (secret) => createHash("sha256").update(secret).digest("hex");
const cleanId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,180}$/.test(value) ? value : "";
const cleanEmail = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";
const cleanName = (value) => typeof value === "string" ? value.trim() : "";

function assertStaffCaller(auth) {
  if (!auth?.uid || auth.token?.firebase?.sign_in_provider === "anonymous") {
    fail("permission-denied", "Staff authentication is required.");
  }
}

function canManageStaff(account, restaurantId) {
  const profile = staffProfileFor(account, restaurantId);
  return profile?.active === true && (
    profile.role === "PLATFORM_ADMIN"
    || (profile.role === "RESTAURANT_OWNER"
      && Array.isArray(profile.restaurantIds)
      && profile.restaurantIds.includes(restaurantId))
  );
}

function inviteExpired(invite) {
  const expires = invite?.expiresAt?.toMillis?.() ?? 0;
  return !expires || expires <= Date.now();
}

function publicInvite(id, invite) {
  return {
    id,
    email: String(invite.email ?? ""),
    displayName: String(invite.displayName ?? ""),
    role: invite.role,
    restaurantId: invite.restaurantId,
    branchId: invite.branchId ?? null,
    status: invite.status,
    expiresAtMs: invite.expiresAt?.toMillis?.() ?? null,
  };
}

async function loadCaller(db, uid, restaurantId) {
  const snap = await db.collection("users").doc(uid).get();
  return snap.exists ? staffProfileFor(snap.data(), restaurantId) : null;
}

async function callerInTransaction(tx, db, uid, restaurantId, message) {
  const snap = await tx.get(db.collection("users").doc(uid));
  const profile = snap.exists ? staffProfileFor(snap.data(), restaurantId) : null;
  if (!canManageStaff(profile, restaurantId)) fail("permission-denied", message);
  return profile;
}

function assertRestaurant(snap) {
  if (!snap.exists || snap.data()?.active === false) fail("failed-precondition", "This restaurant is unavailable.");
}

function assertBranch(snap, restaurantId) {
  if (!snap.exists || snap.data()?.restaurantId !== restaurantId || snap.data()?.active === false) {
    fail("failed-precondition", "This branch is unavailable.");
  }
}

async function emailTaken(tx, db, email) {
  const users = await tx.get(db.collection("users").where("email", "==", email).limit(1));
  if (!users.empty) return true;
  const invites = await tx.get(db.collection("staffInvites").where("email", "==", email).where("status", "==", "PENDING").limit(5));
  return invites.docs.some((doc) => !inviteExpired(doc.data()));
}

async function otherActiveOwners(tx, db, restaurantId, uid) {
  const [legacy, members] = await Promise.all([
    tx.get(db.collection("users").where("role", "==", "RESTAURANT_OWNER").where("restaurantIds", "array-contains", restaurantId)),
    tx.get(db.collection("users").where("membershipRestaurantIds", "array-contains", restaurantId)),
  ]);
  const owners = new Map([...legacy.docs, ...members.docs].map((doc) => [doc.id, doc]));
  return [...owners.values()].filter((doc) => {
    const membership = staffMembership(doc.data(), restaurantId);
    return doc.id !== uid && doc.data().active === true && membership?.role === "RESTAURANT_OWNER" && membership.active;
  });
}

/** Shared write that serializes staff changes within one restaurant. */
function staffRevision() {
  return { staffRevision: FieldValue.increment(1) };
}

function writeAudit(tx, db, entry) {
  tx.set(db.collection("auditLogs").doc(), {
    ...entry,
    createdAt: FieldValue.serverTimestamp(),
  });
}

function staffScope(role, restaurantId, branchId) {
  if (role === "RESTAURANT_OWNER") {
    return { restaurantIds: [restaurantId], restaurantId: null, branchId: null };
  }
  return { restaurantIds: [], restaurantId, branchId };
}

export async function createStaffInvite(db, auth, data) {
  assertStaffCaller(auth);
  const restaurantId = cleanId(data?.restaurantId);
  const role = data?.role;
  const email = cleanEmail(data?.email);
  const displayName = cleanName(data?.displayName);
  const branchId = role === "SHIFT_MANAGER" ? cleanId(data?.branchId) : "";
  if (!restaurantId || !STAFF_ROLES.includes(role) || !EMAIL_PATTERN.test(email) || email.length > 200
    || displayName.length < 1 || displayName.length > 120
    || (role === "SHIFT_MANAGER" && !branchId)) {
    fail("invalid-argument", "Enter a name, email, role, and branch when inviting a shift manager.");
  }
  const token = randomBytes(32).toString("hex");
  const inviteId = digest(token);
  const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_TTL_MS);
  await db.runTransaction(async (tx) => {
    const profile = await callerInTransaction(tx, db, auth.uid, restaurantId, "Only a restaurant owner can invite staff.");
    const restaurantRef = db.collection("restaurants").doc(restaurantId);
    const inviteRef = db.collection("staffInvites").doc(inviteId);
    const [restaurant, branch, existing] = await Promise.all([
      tx.get(restaurantRef),
      role === "SHIFT_MANAGER" ? tx.get(db.collection("branches").doc(branchId)) : null,
      tx.get(inviteRef),
    ]);
    assertRestaurant(restaurant);
    if (branch) assertBranch(branch, restaurantId);
    if (await emailTaken(tx, db, email)) fail("failed-precondition", "That email already has access or a pending invitation.");
    if (existing.exists) fail("failed-precondition", "Could not create the invitation.");
    tx.update(restaurantRef, staffRevision());
    tx.create(inviteRef, {
      restaurantId,
      branchId: role === "SHIFT_MANAGER" ? branchId : null,
      email,
      displayName,
      role,
      status: "PENDING",
      createdBy: auth.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt,
    });
    writeAudit(tx, db, {
      restaurantId,
      branchId: role === "SHIFT_MANAGER" ? branchId : "",
      actorId: auth.uid,
      actorName: cleanName(profile.displayName) || auth.uid,
      role: profile.role,
      action: "STAFF_INVITED",
      detail: { inviteId, email, invitedRole: role, branchId: branchId || null },
    });
  });
  return { inviteId, token, expiresAtMs: expiresAt.toMillis(), email, role, branchId: branchId || null };
}

function publicStaff(uid, user, membership) {
  return {
    uid,
    role: membership.role,
    displayName: String(user.displayName ?? ""),
    email: String(user.email ?? ""),
    active: user.active === true && membership.active,
    ...staffScope(membership.role, membership.restaurantId, membership.branchId),
  };
}

export async function listRestaurantStaff(db, auth, data) {
  assertStaffCaller(auth);
  const restaurantId = cleanId(data?.restaurantId);
  if (!restaurantId) fail("invalid-argument", "Select a restaurant.");
  const profile = await loadCaller(db, auth.uid, restaurantId);
  if (!canManageStaff(profile, restaurantId)) fail("permission-denied", "Only a restaurant owner can view staff.");
  const [owners, managers, members] = await Promise.all([
    db.collection("users").where("restaurantIds", "array-contains", restaurantId).where("role", "==", "RESTAURANT_OWNER").get(),
    db.collection("users").where("restaurantId", "==", restaurantId).where("role", "==", "SHIFT_MANAGER").get(),
    db.collection("users").where("membershipRestaurantIds", "array-contains", restaurantId).get(),
  ]);
  const byId = new Map();
  for (const doc of [...owners.docs, ...managers.docs, ...members.docs]) {
    const user = doc.data();
    const membership = staffMembership(user, restaurantId);
    if (membership) byId.set(doc.id, publicStaff(doc.id, user, membership));
  }
  return { users: [...byId.values()].sort((a, b) => a.displayName.localeCompare(b.displayName)) };
}

export async function listStaffInvites(db, auth, data) {
  assertStaffCaller(auth);
  const restaurantId = cleanId(data?.restaurantId);
  if (!restaurantId) fail("invalid-argument", "Select a restaurant.");
  const profile = await loadCaller(db, auth.uid, restaurantId);
  if (!canManageStaff(profile, restaurantId)) fail("permission-denied", "Only a restaurant owner can view invitations.");
  const snap = await db.collection("staffInvites").where("restaurantId", "==", restaurantId).where("status", "==", "PENDING").get();
  return {
    invites: snap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }))
      .filter((invite) => !inviteExpired(invite))
      .map((invite) => publicInvite(invite.id, invite)),
  };
}

export async function resendStaffInvite(db, auth, data) {
  assertStaffCaller(auth);
  const restaurantId = cleanId(data?.restaurantId);
  const inviteId = typeof data?.inviteId === "string" && /^[a-f0-9]{64}$/.test(data.inviteId) ? data.inviteId : "";
  if (!restaurantId || !inviteId) fail("invalid-argument", "Select a pending invitation.");
  const token = randomBytes(32).toString("hex");
  const nextId = digest(token);
  const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_TTL_MS);
  const invite = await db.runTransaction(async (tx) => {
    const profile = await callerInTransaction(tx, db, auth.uid, restaurantId, "Only a restaurant owner can resend invitations.");
    const currentRef = db.collection("staffInvites").doc(inviteId);
    const current = await tx.get(currentRef);
    const row = current.data();
    if (!row || row.restaurantId !== restaurantId || row.status !== "PENDING" || inviteExpired(row)) {
      fail("failed-precondition", "This invitation is no longer pending.");
    }
    tx.update(currentRef, { status: "CANCELLED", updatedAt: FieldValue.serverTimestamp(), cancelledReason: "RESENT" });
    tx.create(db.collection("staffInvites").doc(nextId), {
      restaurantId: row.restaurantId,
      branchId: row.branchId ?? null,
      email: row.email,
      displayName: row.displayName,
      role: row.role,
      status: "PENDING",
      createdBy: auth.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt,
      resentFrom: inviteId,
    });
    writeAudit(tx, db, {
      restaurantId,
      branchId: row.branchId ?? "",
      actorId: auth.uid,
      actorName: cleanName(profile.displayName) || auth.uid,
      role: profile.role,
      action: "STAFF_INVITE_RESENT",
      detail: { inviteId: nextId, previousInviteId: inviteId, email: row.email, invitedRole: row.role },
    });
    return row;
  });
  return { inviteId: nextId, token, expiresAtMs: expiresAt.toMillis(), email: invite.email, role: invite.role, branchId: invite.branchId ?? null };
}

export async function cancelStaffInvite(db, auth, data) {
  assertStaffCaller(auth);
  const restaurantId = cleanId(data?.restaurantId);
  const inviteId = typeof data?.inviteId === "string" && /^[a-f0-9]{64}$/.test(data.inviteId) ? data.inviteId : "";
  if (!restaurantId || !inviteId) fail("invalid-argument", "Select a pending invitation.");
  await db.runTransaction(async (tx) => {
    const profile = await callerInTransaction(tx, db, auth.uid, restaurantId, "Only a restaurant owner can cancel invitations.");
    const ref = db.collection("staffInvites").doc(inviteId);
    const snap = await tx.get(ref);
    const row = snap.data();
    if (!row || row.restaurantId !== restaurantId || row.status !== "PENDING") {
      fail("failed-precondition", "This invitation is no longer pending.");
    }
    tx.update(ref, { status: "CANCELLED", updatedAt: FieldValue.serverTimestamp(), cancelledReason: "CANCELLED" });
    writeAudit(tx, db, {
      restaurantId,
      branchId: row.branchId ?? "",
      actorId: auth.uid,
      actorName: cleanName(profile.displayName) || auth.uid,
      role: profile.role,
      action: "STAFF_INVITE_CANCELLED",
      detail: { inviteId, email: row.email, invitedRole: row.role },
    });
  });
  return { ok: true };
}

export async function previewStaffInvite(db, data) {
  const token = typeof data?.token === "string" ? data.token.trim() : "";
  if (!TOKEN_PATTERN.test(token)) fail("invalid-argument", "This invitation link is invalid.");
  const snap = await db.collection("staffInvites").doc(digest(token)).get();
  const invite = snap.data();
  if (!invite || invite.status !== "PENDING" || inviteExpired(invite)) {
    fail("failed-precondition", "This invitation is invalid, expired, or cancelled.");
  }
  const restaurant = await db.collection("restaurants").doc(invite.restaurantId).get();
  return {
    email: invite.email,
    displayName: invite.displayName,
    role: invite.role,
    restaurantName: String(restaurant.data()?.name ?? ""),
    branchId: invite.branchId ?? null,
  };
}

export async function redeemStaffInvite(db, authAdmin, data) {
  const token = typeof data?.token === "string" ? data.token.trim() : "";
  const password = typeof data?.password === "string" ? data.password : "";
  const displayName = cleanName(data?.displayName);
  if (!TOKEN_PATTERN.test(token)) fail("invalid-argument", "This invitation link is invalid.");
  if (password.length < 12 || password.length > 128) fail("invalid-argument", "Choose a password with at least 12 characters.");
  if (displayName.length < 1 || displayName.length > 120) fail("invalid-argument", "Enter your full name.");

  const inviteRef = db.collection("staffInvites").doc(digest(token));
  const inviteSnap = await inviteRef.get();
  const invite = inviteSnap.data();
  if (!invite || invite.status !== "PENDING" || inviteExpired(invite)) {
    fail("failed-precondition", "This invitation is invalid, expired, or cancelled.");
  }

  let created;
  try {
    created = await authAdmin.createUser({
      email: invite.email,
      password,
      displayName,
      emailVerified: false,
      disabled: false,
    });
  } catch (error) {
    if (error?.code === "auth/email-already-exists") fail("failed-precondition", "That email already has a login.");
    fail("failed-precondition", "The login could not be created.");
  }

  try {
    await db.runTransaction(async (tx) => {
      const current = await tx.get(inviteRef);
      const row = current.data();
      if (!row || row.status !== "PENDING" || inviteExpired(row)) {
        fail("failed-precondition", "This invitation is invalid, expired, or cancelled.");
      }
      const restaurantRef = db.collection("restaurants").doc(row.restaurantId);
      const [restaurant, branch] = await Promise.all([
        tx.get(restaurantRef),
        row.role === "SHIFT_MANAGER" && cleanId(row.branchId) ? tx.get(db.collection("branches").doc(row.branchId)) : null,
      ]);
      assertRestaurant(restaurant);
      if (row.role === "SHIFT_MANAGER") {
        if (!branch) fail("failed-precondition", "This branch is unavailable.");
        assertBranch(branch, row.restaurantId);
      }
      const scope = staffScope(row.role, row.restaurantId, row.branchId);
      tx.create(db.collection("users").doc(created.uid), {
        role: row.role,
        displayName,
        email: row.email,
        active: true,
        ...scope,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.update(restaurantRef, {
        ...staffRevision(),
        ...(row.role === "RESTAURANT_OWNER" ? {
          ownerIds: FieldValue.arrayUnion(created.uid),
          updatedAt: FieldValue.serverTimestamp(),
        } : {}),
      });
      tx.update(inviteRef, {
        status: "REDEEMED",
        redeemedUid: created.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
      writeAudit(tx, db, {
        restaurantId: row.restaurantId,
        branchId: row.branchId ?? "",
        actorId: created.uid,
        actorName: displayName,
        role: row.role,
        action: "STAFF_INVITE_REDEEMED",
        detail: { inviteId: inviteRef.id, email: row.email, invitedRole: row.role },
      });
    });
  } catch (error) {
    await authAdmin.deleteUser(created.uid).catch(() => undefined);
    throw error;
  }
  return { email: invite.email, uid: created.uid };
}

async function loadManagedUser(tx, db, auth, restaurantId, uid, message) {
  const profile = await callerInTransaction(tx, db, auth.uid, restaurantId, message);
  const userRef = db.collection("users").doc(uid);
  const restaurantRef = db.collection("restaurants").doc(restaurantId);
  const [userSnap, restaurantSnap] = await Promise.all([tx.get(userRef), tx.get(restaurantRef)]);
  if (!userSnap.exists) fail("not-found", "This account does not exist.");
  const user = userSnap.data();
  const memberships = staffMemberships(user);
  const membership = memberships.get(restaurantId);
  if (!membership) fail("permission-denied", "This account is outside the restaurant.");
  if (!restaurantSnap.exists) fail("failed-precondition", "This restaurant is unavailable.");
  return { profile, userRef, user, memberships, membership, restaurantRef, restaurant: restaurantSnap.data() };
}

/** Writes one restaurant's membership and leaves every other membership as it was. */
function membershipUpdate(user, memberships, next) {
  if (!hasStaffMemberships(user) && memberships.size === 1) {
    return {
      role: next.role,
      active: next.active,
      ...staffScope(next.role, next.restaurantId, next.branchId),
      updatedAt: FieldValue.serverTimestamp(),
    };
  }
  const updated = new Map(memberships);
  updated.set(next.restaurantId, next);
  return { ...staffMembershipFields(updated), updatedAt: FieldValue.serverTimestamp() };
}

function auditScope(membership) {
  const scope = staffScope(membership.role, membership.restaurantId, membership.branchId);
  return { role: membership.role, branchId: scope.branchId, restaurantIds: scope.restaurantIds };
}

export async function changeStaffRole(db, auth, data) {
  assertStaffCaller(auth);
  const restaurantId = cleanId(data?.restaurantId);
  const uid = cleanId(data?.uid);
  const role = data?.role;
  const branchId = role === "SHIFT_MANAGER" ? cleanId(data?.branchId) : "";
  if (!restaurantId || !uid || !STAFF_ROLES.includes(role) || (role === "SHIFT_MANAGER" && !branchId)) {
    fail("invalid-argument", "Select an account, role, and branch when needed.");
  }

  await db.runTransaction(async (tx) => {
    const { profile, userRef, user, memberships, membership, restaurantRef, restaurant } =
      await loadManagedUser(tx, db, auth, restaurantId, uid, "Only a restaurant owner can change staff roles.");
    if (role === "SHIFT_MANAGER") assertBranch(await tx.get(db.collection("branches").doc(branchId)), restaurantId);
    if (membership.role === role && (role !== "SHIFT_MANAGER" || membership.branchId === branchId)) return;

    if (membership.role === "RESTAURANT_OWNER" && membership.active && role !== "RESTAURANT_OWNER"
      && !(await otherActiveOwners(tx, db, restaurantId, uid)).length) {
      fail("failed-precondition", "The last active owner cannot be changed.");
    }

    const next = { restaurantId, role, branchId: role === "SHIFT_MANAGER" ? branchId : null, active: membership.active };
    tx.update(userRef, membershipUpdate(user, memberships, next));
    const ownerIds = Array.isArray(restaurant.ownerIds) ? restaurant.ownerIds : [];
    const restaurantUpdate = staffRevision();
    if (role === "RESTAURANT_OWNER" && !ownerIds.includes(uid)) {
      Object.assign(restaurantUpdate, { ownerIds: FieldValue.arrayUnion(uid), updatedAt: FieldValue.serverTimestamp() });
    }
    if (membership.role === "RESTAURANT_OWNER" && role !== "RESTAURANT_OWNER") {
      Object.assign(restaurantUpdate, { ownerIds: FieldValue.arrayRemove(uid), updatedAt: FieldValue.serverTimestamp() });
    }
    tx.update(restaurantRef, restaurantUpdate);
    writeAudit(tx, db, {
      restaurantId,
      branchId: branchId || membership.branchId || "",
      actorId: auth.uid,
      actorName: cleanName(profile.displayName) || auth.uid,
      role: profile.role,
      action: "STAFF_ROLE_CHANGED",
      detail: { uid, email: user.email ?? "", before: auditScope(membership), after: auditScope(next) },
    });
  });
  return { ok: true };
}

export async function setStaffActive(db, auth, data) {
  assertStaffCaller(auth);
  const restaurantId = cleanId(data?.restaurantId);
  const uid = cleanId(data?.uid);
  const active = data?.active;
  if (!restaurantId || !uid || typeof active !== "boolean") fail("invalid-argument", "Select an account to update.");

  await db.runTransaction(async (tx) => {
    const { profile, userRef, user, memberships, membership, restaurantRef } =
      await loadManagedUser(tx, db, auth, restaurantId, uid, "Only a restaurant owner can change staff access.");
    if (membership.active === active) return;

    if (membership.role === "RESTAURANT_OWNER" && membership.active && active === false
      && !(await otherActiveOwners(tx, db, restaurantId, uid)).length) {
      fail("failed-precondition", "The last active owner cannot be deactivated.");
    }

    const next = { ...membership, active };
    const update = !hasStaffMemberships(user) && memberships.size === 1
      ? { active, updatedAt: FieldValue.serverTimestamp() }
      : membershipUpdate(user, memberships, next);
    tx.update(userRef, update);
    tx.update(restaurantRef, staffRevision());
    writeAudit(tx, db, {
      restaurantId,
      branchId: membership.branchId ?? "",
      actorId: auth.uid,
      actorName: cleanName(profile.displayName) || auth.uid,
      role: profile.role,
      action: active ? "STAFF_REACTIVATED" : "STAFF_DEACTIVATED",
      detail: { uid, email: user.email ?? "", before: { active: membership.active }, after: { active } },
    });
  });
  return { ok: true };
}


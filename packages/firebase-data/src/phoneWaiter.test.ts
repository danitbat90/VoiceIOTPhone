import { describe, expect, test } from "vitest";
import type { UserRole } from "./types";
import {
  actorMayAssignRole,
  type AccountActorScope,
  type BranchScope,
  branchAllowsNewOrders,
  itemPaymentBillAmount,
  mayCancelReservedItemAccount,
  mayClosePaidItemAccount,
  projectLedger,
  serviceChargeMinor,
  type StaffActorScope,
  totalCollectedMinor,
} from "./phoneWaiter";

const branchA: BranchScope = { restaurantId: "restaurant-a", branchId: "branch-a" };
const branchA2: BranchScope = { restaurantId: "restaurant-a", branchId: "branch-b" };
const restaurantB: BranchScope = { restaurantId: "restaurant-b", branchId: "branch-b" };

function staffActor(
  role: UserRole,
  restaurantId: string | null,
  branchId: string | null,
  restaurantIds: readonly string[] = [],
): StaffActorScope {
  return { role, restaurantId, branchId, restaurantIds };
}

function accountActor(
  role: AccountActorScope["role"],
  restaurantId: string | null,
  branchId: string | null,
  restaurantIds: readonly string[] = [],
): AccountActorScope {
  return { role, restaurantId, branchId, restaurantIds };
}

const guestActor = accountActor("GUEST", null, null);
const waiterA = accountActor("WAITER", "restaurant-a", "branch-a");
const waiterOtherBranch = accountActor("WAITER", "restaurant-a", "branch-b");
const waiterOtherRestaurant = accountActor("WAITER", "restaurant-b", "branch-b");
const shiftManagerA = accountActor("SHIFT_MANAGER", "restaurant-a", "branch-a");
const shiftManagerOtherBranch = accountActor("SHIFT_MANAGER", "restaurant-a", "branch-b");
const shiftManagerOtherRestaurant = accountActor("SHIFT_MANAGER", "restaurant-b", "branch-b");
const ownerA = accountActor("RESTAURANT_OWNER", null, null, ["restaurant-a"]);
const ownerB = accountActor("RESTAURANT_OWNER", null, null, ["restaurant-b"]);
const platformAdmin = accountActor("PLATFORM_ADMIN", null, null);
const kitchenA = accountActor("KITCHEN_EMPLOYEE", "restaurant-a", "branch-a");

describe("phone waiter ledger contracts", () => {
  test("charges one half-up service charge and ignores a disabled rate", () => {
    expect(serviceChargeMinor(10_000, { enabled: true, rateBps: 1000 })).toBe(1_000);
    expect(serviceChargeMinor(1, { enabled: true, rateBps: 5000 })).toBe(1);
    expect(serviceChargeMinor(10_000, { enabled: false, rateBps: 1000 })).toBe(0);
    expect(serviceChargeMinor(0, { enabled: true, rateBps: 1000 })).toBe(0);
    expect(serviceChargeMinor(10_000, { enabled: true, rateBps: 0 })).toBe(0);
    expect(serviceChargeMinor(1, { enabled: true, rateBps: 4999 })).toBe(0);
  });

  test("rejects invalid service-charge inputs before applying the rate", () => {
    expect(() => serviceChargeMinor(Number.NaN, { enabled: true, rateBps: 1000 })).toThrow(/grossItemsMinor/);
    expect(() => serviceChargeMinor(Number.POSITIVE_INFINITY, { enabled: true, rateBps: 1000 })).toThrow(/grossItemsMinor/);
    expect(() => serviceChargeMinor(-1, { enabled: true, rateBps: 1000 })).toThrow(/grossItemsMinor/);
    expect(() => serviceChargeMinor(10.5, { enabled: true, rateBps: 1000 })).toThrow(/grossItemsMinor/);
    expect(() => serviceChargeMinor(10_000, { enabled: true, rateBps: Number.NaN })).toThrow(/rateBps/);
    expect(() => serviceChargeMinor(10_000, { enabled: true, rateBps: Number.POSITIVE_INFINITY })).toThrow(/rateBps/);
    expect(() => serviceChargeMinor(10_000, { enabled: true, rateBps: -1 })).toThrow(/rateBps/);
    expect(() => serviceChargeMinor(10_000, { enabled: true, rateBps: 10.5 })).toThrow(/rateBps/);
    expect(() => serviceChargeMinor(10_000, { enabled: false, rateBps: -1 })).toThrow(/rateBps/);
    expect(() => serviceChargeMinor(-1, { enabled: false, rateBps: 1000 })).toThrow(/grossItemsMinor/);
  });

  test("caps a separate item payment at the remaining shared balance", () => {
    expect(itemPaymentBillAmount(8_000, 10_000)).toBe(8_000);
    expect(itemPaymentBillAmount(8_000, 5_000)).toBe(5_000);
    expect(itemPaymentBillAmount(8_000, 0)).toBe(0);
  });

  test("keeps tips out of the bill balance and does not charge service twice", () => {
    const ledger = projectLedger({
      grossItemsMinor: 30_000,
      serviceCharge: { enabled: true, rateBps: 0 },
      paidMinor: 22_000,
      reservedMinor: 0,
      tipTotalMinor: 2_500,
      paymentsWithTipsCount: 2,
    });
    expect(ledger.grossTotalMinor).toBe(30_000);
    expect(ledger.sharedPayableMinor).toBe(8_000);
    expect(ledger.outstandingMinor).toBe(8_000);
    expect(ledger.tipTotalMinor).toBe(2_500);
    expect(totalCollectedMinor(8_000, 500)).toBe(8_500);
    const withCharge = projectLedger({
      grossItemsMinor: 10_000,
      serviceCharge: { enabled: true, rateBps: 1000 },
      paidMinor: 0,
      reservedMinor: 0,
      tipTotalMinor: 0,
      paymentsWithTipsCount: 0,
    });
    expect(withCharge.serviceChargeMinor).toBe(1_000);
    expect(withCharge.grossTotalMinor).toBe(11_000);
    expect(serviceChargeMinor(withCharge.grossTotalMinor, { enabled: true, rateBps: 1000 })).not.toBe(withCharge.serviceChargeMinor);
  });

  test("keeps a valid boundary ledger and leaves tips out of both balances", () => {
    const settled = projectLedger({
      grossItemsMinor: 10_000,
      serviceCharge: { enabled: true, rateBps: 1000 },
      paidMinor: 11_000,
      reservedMinor: 0,
      tipTotalMinor: 9_999,
      paymentsWithTipsCount: 1,
    });
    expect(settled.grossTotalMinor).toBe(11_000);
    expect(settled.sharedPayableMinor).toBe(0);
    expect(settled.outstandingMinor).toBe(0);
    expect(settled.tipTotalMinor).toBe(9_999);

    const reserved = projectLedger({
      grossItemsMinor: 10_000,
      serviceCharge: { enabled: true, rateBps: 1000 },
      paidMinor: 1_000,
      reservedMinor: 10_000,
      tipTotalMinor: 0,
      paymentsWithTipsCount: 0,
    });
    expect(reserved.sharedPayableMinor).toBe(0);
    expect(reserved.outstandingMinor).toBe(10_000);

    const tipOnly = projectLedger({
      grossItemsMinor: 0,
      serviceCharge: { enabled: false, rateBps: 0 },
      paidMinor: 0,
      reservedMinor: 0,
      tipTotalMinor: 100,
      paymentsWithTipsCount: 1,
    });
    expect(tipOnly.sharedPayableMinor).toBe(0);
    expect(tipOnly.outstandingMinor).toBe(0);
    expect(tipOnly.tipTotalMinor).toBe(100);
  });

  test("rejects a ledger that would go negative or use a non-integer amount", () => {
    const valid = {
      grossItemsMinor: 10_000,
      serviceCharge: { enabled: true, rateBps: 1000 },
      paidMinor: 0,
      reservedMinor: 0,
      tipTotalMinor: 0,
      paymentsWithTipsCount: 0,
    };
    expect(() => projectLedger({ ...valid, paidMinor: 11_001 })).toThrow(/grossTotalMinor/);
    expect(() => projectLedger({ ...valid, paidMinor: 10_000, reservedMinor: 1_001 })).toThrow(/grossTotalMinor/);
    expect(() => projectLedger({ ...valid, paidMinor: -1 })).toThrow(/paidMinor/);
    expect(() => projectLedger({ ...valid, reservedMinor: -1 })).toThrow(/reservedMinor/);
    expect(() => projectLedger({ ...valid, grossItemsMinor: -1 })).toThrow(/grossItemsMinor/);
    expect(() => projectLedger({ ...valid, tipTotalMinor: -1 })).toThrow(/tipTotalMinor/);
    expect(() => projectLedger({ ...valid, tipTotalMinor: 1.5 })).toThrow(/tipTotalMinor/);
    expect(() => projectLedger({ ...valid, tipTotalMinor: Number.NaN })).toThrow(/tipTotalMinor/);
    expect(() => projectLedger({ ...valid, paidMinor: Number.POSITIVE_INFINITY })).toThrow(/paidMinor/);
    expect(() => projectLedger({ ...valid, reservedMinor: 0.5 })).toThrow(/reservedMinor/);
    expect(() => projectLedger({ ...valid, paymentsWithTipsCount: 1.5 })).toThrow(/paymentsWithTipsCount/);
  });

  test("blocks new orders unless the branch kitchen is open and every required station is active", () => {
    expect(branchAllowsNewOrders("OPEN", true)).toBe(true);
    expect(branchAllowsNewOrders("OPEN", false)).toBe(false);
    expect(branchAllowsNewOrders("PAUSED", true)).toBe(false);
    expect(branchAllowsNewOrders("CLOSED", true)).toBe(false);
    expect(branchAllowsNewOrders("BUSY", true)).toBe(false);
  });

  test("prevents a shift manager from granting personal roles", () => {
    const manager = staffActor("SHIFT_MANAGER", "restaurant-a", "branch-a");
    expect(actorMayAssignRole(manager, "SHIFT_MANAGER", branchA)).toBe(false);
    expect(actorMayAssignRole(manager, "WAITER", branchA)).toBe(false);
    expect(actorMayAssignRole(manager, "HOSTESS", branchA)).toBe(false);
    expect(actorMayAssignRole(manager, "KITCHEN_EMPLOYEE", branchA)).toBe(false);
    expect(actorMayAssignRole(manager, "RESTAURANT_OWNER", branchA)).toBe(false);
    expect(actorMayAssignRole(manager, "PLATFORM_ADMIN", branchA)).toBe(false);
    expect(actorMayAssignRole(staffActor("WAITER", "restaurant-a", "branch-a"), "WAITER", branchA)).toBe(false);
  });

  test("keeps staff assignment inside the actor's restaurant and branch", () => {
    const manager = staffActor("SHIFT_MANAGER", "restaurant-a", "branch-a");
    expect(actorMayAssignRole(manager, "SHIFT_MANAGER", branchA2)).toBe(false);
    expect(actorMayAssignRole(manager, "WAITER", restaurantB)).toBe(false);
    const owner = staffActor("RESTAURANT_OWNER", null, null, ["restaurant-a"]);
    expect(actorMayAssignRole(owner, "WAITER", branchA2)).toBe(false);
    expect(actorMayAssignRole(owner, "SHIFT_MANAGER", branchA2)).toBe(true);
    expect(actorMayAssignRole(owner, "RESTAURANT_OWNER", branchA2)).toBe(false);
    expect(actorMayAssignRole(staffActor("PLATFORM_ADMIN", null, null), "RESTAURANT_OWNER", branchA)).toBe(true);
    expect(actorMayAssignRole(staffActor("RESTAURANT_OWNER", null, null, ["restaurant-a"]), "SHIFT_MANAGER", restaurantB)).toBe(false);
    expect(actorMayAssignRole(staffActor("RESTAURANT_OWNER", null, null, ["restaurant-a"]), "PLATFORM_ADMIN", branchA)).toBe(false);
    expect(actorMayAssignRole(staffActor("PLATFORM_ADMIN", null, null, ["restaurant-a"]), "WAITER", branchA)).toBe(false);
    expect(actorMayAssignRole(staffActor("KITCHEN_EMPLOYEE", "restaurant-a", "branch-a"), "WAITER", branchA)).toBe(false);
  });

  test("lets the creating guest cancel only a reserved account, and lets staff close a paid account after the session is closed", () => {
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: guestActor, isCreatingGuest: true, target: branchA })).toBe(true);
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: guestActor, isCreatingGuest: false, target: branchA })).toBe(false);
    expect(mayCancelReservedItemAccount({ accountStatus: "PAID", actor: waiterA, isCreatingGuest: false, target: branchA })).toBe(false);
    expect(mayCancelReservedItemAccount({ accountStatus: "CLOSED", actor: waiterA, isCreatingGuest: false, target: branchA })).toBe(false);
    expect(mayCancelReservedItemAccount({ accountStatus: "CANCELLED", actor: waiterA, isCreatingGuest: false, target: branchA })).toBe(false);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: waiterA, sessionStatus: "CLOSED", target: branchA })).toBe(false);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: shiftManagerA, sessionStatus: "CLOSED", target: branchA })).toBe(true);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: ownerA, sessionStatus: "CLOSED", target: branchA })).toBe(true);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: guestActor, sessionStatus: "CLOSED", target: branchA })).toBe(false);
    expect(mayClosePaidItemAccount({ accountStatus: "RESERVED", actor: waiterA, sessionStatus: "OPEN", target: branchA })).toBe(false);
    expect(mayClosePaidItemAccount({ accountStatus: "CLOSED", actor: waiterA, sessionStatus: "OPEN", target: branchA })).toBe(false);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: platformAdmin, sessionStatus: "OPEN", target: branchA })).toBe(true);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: platformAdmin, sessionStatus: "OPEN", target: restaurantB })).toBe(true);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: kitchenA, sessionStatus: "OPEN", target: branchA })).toBe(false);
  });

  test("limits item-account cancel and close to the actor's branch, and lets an owner cross branches in their restaurant", () => {
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: waiterA, isCreatingGuest: false, target: branchA })).toBe(false);
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: waiterOtherBranch, isCreatingGuest: false, target: branchA })).toBe(false);
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: waiterOtherRestaurant, isCreatingGuest: false, target: branchA })).toBe(false);
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: shiftManagerA, isCreatingGuest: false, target: branchA })).toBe(true);
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: shiftManagerOtherBranch, isCreatingGuest: false, target: branchA })).toBe(false);
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: shiftManagerOtherRestaurant, isCreatingGuest: false, target: branchA })).toBe(false);
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: ownerA, isCreatingGuest: false, target: branchA2 })).toBe(true);
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: ownerB, isCreatingGuest: false, target: branchA })).toBe(false);
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: platformAdmin, isCreatingGuest: false, target: branchA })).toBe(true);
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: platformAdmin, isCreatingGuest: false, target: restaurantB })).toBe(true);
    expect(mayCancelReservedItemAccount({ accountStatus: "RESERVED", actor: kitchenA, isCreatingGuest: false, target: branchA })).toBe(false);

    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: waiterA, sessionStatus: "OPEN", target: branchA })).toBe(false);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: waiterOtherBranch, sessionStatus: "CLOSED", target: branchA })).toBe(false);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: waiterOtherRestaurant, sessionStatus: "OPEN", target: branchA })).toBe(false);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: shiftManagerA, sessionStatus: "OPEN", target: branchA })).toBe(true);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: shiftManagerOtherBranch, sessionStatus: "CLOSED", target: branchA })).toBe(false);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: shiftManagerOtherRestaurant, sessionStatus: "OPEN", target: branchA })).toBe(false);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: ownerA, sessionStatus: "CLOSED", target: branchA2 })).toBe(true);
    expect(mayClosePaidItemAccount({ accountStatus: "PAID", actor: ownerB, sessionStatus: "CLOSED", target: branchA })).toBe(false);
  });
});

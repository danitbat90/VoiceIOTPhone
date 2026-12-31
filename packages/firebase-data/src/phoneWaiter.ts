import type { KitchenStatus, UserRole } from "./types";

/** Branch kitchen states that the phone ordering rule understands. `BUSY` is legacy and does not allow new orders. */
export type PhoneKitchenStatus = Extract<KitchenStatus, "OPEN" | "PAUSED" | "CLOSED">;

export type PreparationStationStatus = "ACTIVE" | "PAUSED";

/** Board a preparation station uses. Legacy station documents may not store one. */
export type PreparationStationType = "KITCHEN" | "BAR";

export type ItemPaymentAccountStatus = "RESERVED" | "PAID" | "CLOSED" | "CANCELLED";

export type TableSessionStatus = "OPEN" | "CLOSED";

export type PaymentMethod = "CASH" | "DEMO_CARD";

export type PaymentRecordingSource = "STAFF_RECORDED" | "DEMO_PROVIDER";

export type PaymentInitiatedBy = "GUEST" | "STAFF";

export interface BranchServiceChargeConfig {
  enabled: boolean;
  rateBps: number;
}

export interface LedgerProjectionInput {
  grossItemsMinor: number;
  serviceChargeMinor: number;
  paidMinor: number;
  reservedMinor: number;
  tipTotalMinor: number;
  paymentsWithTipsCount: number;
}

export interface LedgerProjection {
  grossItemsMinor: number;
  serviceChargeMinor: number;
  grossTotalMinor: number;
  paidMinor: number;
  reservedMinor: number;
  sharedPayableMinor: number;
  outstandingMinor: number;
  tipTotalMinor: number;
  paymentsWithTipsCount: number;
}

export interface BranchScope {
  restaurantId: string;
  branchId: string;
}

/** Staff identity used by branch-scoped authorization. A platform admin may operate any branch. */
export interface StaffActorScope {
  role: UserRole;
  restaurantId: string | null;
  branchId: string | null;
  restaurantIds: readonly string[];
}

/** Guest or staff identity for an item-payment account action. */
export interface AccountActorScope {
  role: UserRole | "GUEST";
  restaurantId: string | null;
  branchId: string | null;
  restaurantIds: readonly string[];
}

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
}

function hasScopeId(value: string | null): value is string {
  return typeof value === "string" && value.length > 0;
}

function assignedBranchMatches(actor: { restaurantId: string | null; branchId: string | null }, target: BranchScope): boolean {
  return hasScopeId(actor.restaurantId)
    && hasScopeId(actor.branchId)
    && hasScopeId(target.restaurantId)
    && hasScopeId(target.branchId)
    && actor.restaurantId === target.restaurantId
    && actor.branchId === target.branchId;
}

function ownsTargetRestaurant(restaurantIds: readonly string[], target: BranchScope): boolean {
  return hasScopeId(target.restaurantId)
    && hasScopeId(target.branchId)
    && restaurantIds.includes(target.restaurantId);
}

/** One branch service charge, half-up on the minor unit. Not a tax calculation. */
export function serviceChargeMinor(grossItemsMinor: number, config: BranchServiceChargeConfig): number {
  assertNonNegativeInteger(grossItemsMinor, "grossItemsMinor");
  assertNonNegativeInteger(config.rateBps, "rateBps");
  if (typeof config.enabled !== "boolean") {
    throw new Error("serviceCharge.enabled must be a boolean");
  }
  if (!config.enabled || config.rateBps === 0 || grossItemsMinor === 0) return 0;
  return Math.round((grossItemsMinor * config.rateBps) / 10000);
}

/** `MIN(full selection price, remaining shared table balance)`. Zero when nothing remains payable. */
export function itemPaymentBillAmount(fullSelectionPriceMinor: number, remainingSharedBalanceMinor: number): number {
  if (fullSelectionPriceMinor <= 0 || remainingSharedBalanceMinor <= 0) return 0;
  return Math.min(fullSelectionPriceMinor, remainingSharedBalanceMinor);
}

export function projectLedger(input: Omit<LedgerProjectionInput, "serviceChargeMinor"> & { serviceCharge: BranchServiceChargeConfig }): LedgerProjection {
  assertNonNegativeInteger(input.grossItemsMinor, "grossItemsMinor");
  assertNonNegativeInteger(input.paidMinor, "paidMinor");
  assertNonNegativeInteger(input.reservedMinor, "reservedMinor");
  assertNonNegativeInteger(input.tipTotalMinor, "tipTotalMinor");
  assertNonNegativeInteger(input.paymentsWithTipsCount, "paymentsWithTipsCount");
  const serviceCharge = serviceChargeMinor(input.grossItemsMinor, input.serviceCharge);
  const grossTotalMinor = input.grossItemsMinor + serviceCharge;
  assertNonNegativeInteger(grossTotalMinor, "grossTotalMinor");
  if (input.paidMinor + input.reservedMinor > grossTotalMinor) {
    throw new Error("paidMinor + reservedMinor exceeds grossTotalMinor");
  }
  return {
    grossItemsMinor: input.grossItemsMinor,
    serviceChargeMinor: serviceCharge,
    grossTotalMinor,
    paidMinor: input.paidMinor,
    reservedMinor: input.reservedMinor,
    sharedPayableMinor: grossTotalMinor - input.paidMinor - input.reservedMinor,
    outstandingMinor: grossTotalMinor - input.paidMinor,
    tipTotalMinor: input.tipTotalMinor,
    paymentsWithTipsCount: input.paymentsWithTipsCount,
  };
}

export function totalCollectedMinor(billAmountMinor: number, tipAmountMinor: number): number {
  return billAmountMinor + tipAmountMinor;
}

/** New phone orders require an open branch kitchen and every required station active. */
export function branchAllowsNewOrders(kitchenStatus: KitchenStatus, requiredStationsActive: boolean): boolean {
  return ["OPEN", "BUSY"].includes(kitchenStatus) && requiredStationsActive;
}

export function shiftManagerMayAssignRole(_targetRole: UserRole): boolean {
  return false;
}

export function actorMayAssignRole(actor: StaffActorScope, targetRole: UserRole, target: BranchScope): boolean {
  if (targetRole === "SHIFT_MANAGER") {
    return hasScopeId(target.restaurantId) && hasScopeId(target.branchId)
      && (actor.role === "PLATFORM_ADMIN" || (actor.role === "RESTAURANT_OWNER" && ownsTargetRestaurant(actor.restaurantIds, target)));
  }
  return actor.role === "PLATFORM_ADMIN" && (targetRole === "PLATFORM_ADMIN" || targetRole === "RESTAURANT_OWNER");
}

function mayOperateOnAccount(actor: AccountActorScope, target: BranchScope): boolean {
  if (actor.role === "PLATFORM_ADMIN") return hasScopeId(target.restaurantId) && hasScopeId(target.branchId);
  if (actor.role === "RESTAURANT_OWNER") return ownsTargetRestaurant(actor.restaurantIds, target);
  if (actor.role === "SHIFT_MANAGER") return assignedBranchMatches(actor, target);
  return false;
}

export function mayCancelReservedItemAccount(input: {
  accountStatus: ItemPaymentAccountStatus;
  actor: AccountActorScope;
  isCreatingGuest: boolean;
  target: BranchScope;
}): boolean {
  if (input.accountStatus !== "RESERVED") return false;
  if (input.actor.role === "GUEST") return input.isCreatingGuest;
  return mayOperateOnAccount(input.actor, input.target);
}

/** Closing a paid account is allowed while the table session is open and after it is closed. It does not change the session. */
export function mayClosePaidItemAccount(input: {
  accountStatus: ItemPaymentAccountStatus;
  actor: AccountActorScope;
  sessionStatus: TableSessionStatus;
  target: BranchScope;
}): boolean {
  if (input.accountStatus !== "PAID") return false;
  if (input.sessionStatus !== "OPEN" && input.sessionStatus !== "CLOSED") return false;
  return mayOperateOnAccount(input.actor, input.target);
}

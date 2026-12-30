/** Every unfinished preparation state. READY stays here because Runners still have to serve it. */
export const STATION_PREPARATION_STATUSES = ["PENDING", "IN_PROGRESS", "READY"];

/** Manager approval queries must also include work waiting for release. */
export const LIVE_PREPARATION_STATUSES = ["HELD", ...STATION_PREPARATION_STATUSES];

/** States in which an unpriced remake still waits for a pricing decision. */
export const UNDECIDED_REMAKE_STATUSES = [...LIVE_PREPARATION_STATUSES, "SERVED"];

/** Served history kept for Runner undo-serve. Matches the Runner Done window. */
export const SERVED_HISTORY_SECONDS = 15 * 60;

/** How often the served-history window moves forward on a board that stays open. */
export const SERVED_HISTORY_REFRESH_SECONDS = 5 * 60;

export function isActivePreparationTask(status: string | undefined): boolean {
  return status !== "SERVED" && status !== "CANCELLED" && status !== "HELD";
}

export function showsAllergyIndicator(task: { status?: string; allergyFlag?: boolean }): boolean {
  return task.allergyFlag === true && isActivePreparationTask(task.status);
}

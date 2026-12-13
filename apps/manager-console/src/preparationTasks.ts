export function isActivePreparationTask(status: string | undefined): boolean {
  return status !== "SERVED" && status !== "CANCELLED" && status !== "HELD";
}

export function showsAllergyIndicator(task: { status?: string; allergyFlag?: boolean }): boolean {
  return task.allergyFlag === true && isActivePreparationTask(task.status);
}

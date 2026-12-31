export function operatingAvailable(restaurant, branch, table) {
  return restaurant?.active !== false
    && restaurant?.orderingEnabled !== false
    && branch?.active !== false
    && branch?.orderingEnabled !== false
    && table?.active !== false
    && ["OPEN", "BUSY"].includes(branch?.kitchenStatus ?? "OPEN");
}


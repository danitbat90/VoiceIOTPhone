import type {
  AgentMenuItemContext,
  AgentTurnContext,
  BranchProfile,
  ConversationInternalNote,
  ConversationMessage,
  ConversationSession,
  Menu,
  MenuCategory,
  MenuItem,
  MenuItemBranchSetting,
  ModifierGroup,
  OrderDraft,
  RestaurantProfile,
  TableProfile,
} from "./types";
import { resolveMenuItemForBranch } from "./menuOrders";

export function buildAgentMenuContext(input: {
  branchId: string;
  menus: Menu[];
  categories: MenuCategory[];
  items: MenuItem[];
  modifiers: ModifierGroup[];
  branchSettings: MenuItemBranchSetting[];
}): AgentMenuItemContext[] {
  return input.items.flatMap((item) => {
    const effective = resolveMenuItemForBranch(item, input.branchId, input.branchSettings, {
      menus: input.menus,
      categories: input.categories,
    });
    if (!effective.available) return [];
    return [{
      id: item.id,
      name: item.name,
      aliases: item.aliases,
      description: item.description,
      categoryId: item.categoryId,
      price: item.price,
      currency: item.currency,
      ingredients: item.ingredients,
      ingredientDataStatus: item.ingredientDataStatus,
      allergens: item.allergens,
      mayContain: item.mayContain,
      allergenDataStatus: item.allergenDataStatus,
      dietaryTags: item.dietaryTags,
      flavorTags: item.flavorTags,
      recommendationTags: item.recommendationTags,
      spiceLevel: item.spiceLevel,
      preparationTimeMin: effective.preparationTimeMin,
      preparationTimeMax: effective.preparationTimeMax,
      additionalDelayMinutes: effective.additionalDelayMinutes,
      modifierGroups: input.modifiers.filter((group) => group.menuItemId === item.id),
    }];
  });
}

export function buildAgentTurnContext(input: {
  restaurant: RestaurantProfile;
  branch: BranchProfile;
  table: TableProfile;
  session: ConversationSession;
  recentMessages: ConversationMessage[];
  internalNotes?: ConversationInternalNote[];
  orderDraft: OrderDraft | null;
  menus: Menu[];
  categories: MenuCategory[];
  items: MenuItem[];
  modifiers: ModifierGroup[];
  branchSettings: MenuItemBranchSetting[];
}): AgentTurnContext {
  return {
    restaurant: {
      id: input.restaurant.id,
      name: input.restaurant.name,
      conceptDescription: input.restaurant.conceptDescription,
      cuisineTypes: input.restaurant.cuisineTypes,
      serviceStyle: input.restaurant.serviceStyle,
      priceLevel: input.restaurant.priceLevel,
      targetAudience: input.restaurant.targetAudience,
      atmosphereTags: input.restaurant.atmosphereTags,
      defaultLanguage: input.restaurant.defaultLanguage,
      supportedLanguages: input.restaurant.supportedLanguages,
      currency: input.restaurant.currency,
      active: input.restaurant.active,
      orderingEnabled: input.restaurant.orderingEnabled,
      operatingMode: input.restaurant.operatingMode,
    },
    branch: {
      id: input.branch.id,
      name: input.branch.name,
      active: input.branch.active,
      timezone: input.branch.timezone,
      kitchenStatus: input.branch.kitchenStatus,
      estimatedWaitMinutes: input.branch.estimatedWaitMinutes,
      orderingEnabled: input.branch.orderingEnabled,
      weeklyHours: input.branch.weeklyHours,
    },
    table: { id: input.table.id, label: input.table.label, active: input.table.active },
    session: input.session,
    recentMessages: input.recentMessages.slice(-20),
    internalNotes: (input.internalNotes ?? []).slice(-20),
    orderDraft: input.orderDraft,
    availableMenuItems: buildAgentMenuContext({
      branchId: input.branch.id,
      menus: input.menus,
      categories: input.categories,
      items: input.items,
      modifiers: input.modifiers,
      branchSettings: input.branchSettings,
    }),
  };
}

export function validateAgentActions(context: AgentTurnContext, actions: import("./types").AgentAction[]): string[] {
  const errors: string[] = [];
  if (!context.restaurant.active || !context.restaurant.orderingEnabled || !context.branch.active
    || !context.branch.orderingEnabled || !context.table.active
    || ["PAUSED", "CLOSED"].includes(context.branch.kitchenStatus)) {
    if (actions.some((action) => action.type === "ADD_ITEM" || action.type === "UPDATE_QUANTITY")) {
      errors.push("Ordering is currently unavailable for this restaurant, branch, or table.");
    }
  }
  for (const action of actions) {
    if (action.type === "ADD_ITEM") {
      const item = (context.availableMenuItems ?? []).find((candidate) => candidate.id === action.menuItemId);
      if (!item) {
        errors.push(`Menu item ${action.menuItemId} is not available in this branch.`);
        continue;
      }
      if (!Number.isInteger(action.quantity) || action.quantity < 1 || action.quantity > 20) {
        errors.push(`${item.name}: quantity must be an integer between 1 and 20.`);
      }
      const selectedIds = new Set(action.modifierOptionIds);
      for (const group of item.modifierGroups) {
        const selected = group.options.filter((option) => selectedIds.has(option.id));
        if (selected.length < group.minSelections || (group.required && selected.length === 0)) {
          errors.push(`${item.name} / ${group.name}: missing required selection.`);
        }
        if (selected.length > group.maxSelections) {
          errors.push(`${item.name} / ${group.name}: too many selections.`);
        }
        if (selected.some((option) => !option.available)) {
          errors.push(`${item.name} / ${group.name}: an unavailable option was selected.`);
        }
      }
      for (const optionId of selectedIds) {
        const belongsToItem = item.modifierGroups.some((group) => group.options.some((option) => option.id === optionId));
        if (!belongsToItem) errors.push(`${item.name}: modifier option ${optionId} is invalid.`);
      }
    }
    if (action.type === "UPDATE_QUANTITY" && (!Number.isInteger(action.quantity) || action.quantity < 1 || action.quantity > 20)) {
      errors.push(`Line ${action.lineId}: quantity must be an integer between 1 and 20.`);
    }
    if ((action.type === "REMOVE_ITEM" || action.type === "UPDATE_QUANTITY")
      && !context.orderDraft?.items.some((line) => line.lineId === action.lineId)) {
      errors.push(`Order line ${action.lineId} does not exist in the current draft.`);
    }
  }
  return errors;
}

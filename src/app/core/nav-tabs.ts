export type FeatureTab = {
  labelKey: string;
  descKey: string;
  route: string;
  icon: string;
  /** Primary tabs get their own slot in the phone bar; the rest sit under "More". */
  primary: boolean;
  /** Shown in the navigation rail from 600 px. Settings and Profile stay in the account menu there. */
  wide: boolean;
};

/**
 * Main navigation (IMPLEMENTATION_PLAN.md, U1). The owner chose the phone tabs
 * on 2026-12-15: Inventory, Recipes, Meal plan and Cart, with Ingredients,
 * Nutrition, Settings and Profile under "More".
 */
export const NAV_TABS: FeatureTab[] = [
  { labelKey: 'home.inventory',   route: 'inventory',   icon: 'inventory_2',     descKey: 'home.inventoryDesc',   primary: true,  wide: true },
  { labelKey: 'home.ingredients', route: 'ingredients', icon: 'category',        descKey: 'home.ingredientsDesc', primary: false, wide: true },
  { labelKey: 'home.recipes',     route: 'recipes',     icon: 'restaurant_menu', descKey: 'home.recipesDesc',     primary: true,  wide: true },
  { labelKey: 'home.mealPlan',    route: 'meal-plan',   icon: 'event',           descKey: 'home.mealPlanDesc',    primary: true,  wide: true },
  { labelKey: 'home.nutrition',   route: 'nutrition',   icon: 'restaurant',      descKey: 'home.nutritionDesc',   primary: false, wide: true },
  { labelKey: 'home.cart',        route: 'cart',        icon: 'shopping_cart',   descKey: 'home.cartDesc',        primary: true,  wide: true },
  { labelKey: 'home.settings',    route: 'settings',    icon: 'settings',        descKey: 'home.settingsDesc',    primary: false, wide: false },
  { labelKey: 'home.profile',     route: 'profile',     icon: 'person',          descKey: 'home.profileDesc',     primary: false, wide: false },
];

/** Tabs in the phone bar, in bar order. */
export const PHONE_PRIMARY_TABS = NAV_TABS.filter(tab => tab.primary);
/** Destinations under "More" on a phone. */
export const PHONE_MORE_TABS = NAV_TABS.filter(tab => !tab.primary);
/** Destinations in the navigation rail from 600 px, in rail order. */
export const WIDE_TABS = NAV_TABS.filter(tab => tab.wide);

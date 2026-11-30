// The product types a reward can have (2026-11-29, the owner: "filter options" for customers), named like the inventory's categories. HQ picks one per reward in admin
// Rewards catalog (backend catalog.controller.ts rewardFields.category); the Rewards screen shows them as chips in this order, only the
// ones in use. IN_STORE is the old catch-all, now "Other". A type this list does not know is spelled out from its name.
export const REWARD_CATS: Record<string, { labelKey: string; emoji: string; color: string }> = {
  DRINKS:       { labelKey: 'customerRewards.categoryDrinks',    emoji: '🥤', color: '#0EA5E9' },
  ENERGY:       { labelKey: 'customerRewards.categoryEnergy',    emoji: '⚡', color: '#8B5CF6' },
  COFFEE:       { labelKey: 'customerRewards.categoryCoffee',    emoji: '☕', color: '#A16207' },
  SNACKS:       { labelKey: 'customerRewards.categorySnacks',    emoji: '🥔', color: '#F59E0B' },
  CANDY:        { labelKey: 'customerRewards.categoryCandy',     emoji: '🍫', color: '#EC4899' },
  BAKERY:       { labelKey: 'customerRewards.categoryBakery',    emoji: '🍩', color: '#D97706' },
  JERKY:        { labelKey: 'customerRewards.categoryJerky',     emoji: '🥩', color: '#B91C1C' },
  FROZEN_FOODS: { labelKey: 'customerRewards.categoryFrozen',    emoji: '🍨', color: '#06B6D4' },
  HOT_FOODS:    { labelKey: 'customerRewards.categoryHotFoods',  emoji: '🌮', color: '#E63946' },
  GROCERIES:    { labelKey: 'customerRewards.categoryGroceries', emoji: '🛍️', color: '#10B981' },
  FRESH_FOODS:  { labelKey: 'customerRewards.categoryFreshFood', emoji: '🥗', color: '#22C55E' },
  GAS:          { labelKey: 'customerRewards.categoryGas',       emoji: '⛽', color: '#F4A226' },
  IN_STORE:     { labelKey: 'customerRewards.categoryInStore',   emoji: '🛒', color: '#2A9D8F' },
};
export const REWARD_CAT_ORDER = Object.keys(REWARD_CATS);
export const REWARD_CAT_FALLBACK_COLORS = ['#8B5CF6', '#06B6D4', '#10B981', '#F59E0B', '#6366F1'];

// The points chips on the Rewards screen (100 points = $1)
export const REWARD_POINT_BANDS = [
  { key: 'u250', labelKey: 'customerRewards.pointsUpTo',  min: 0,   max: 250, n: 250 },
  { key: '400',  labelKey: 'customerRewards.pointsRange', min: 251, max: 400, n: 400 },
  { key: 'o400', labelKey: 'customerRewards.pointsOver',  min: 401, max: Number.MAX_SAFE_INTEGER, n: 400 },
];

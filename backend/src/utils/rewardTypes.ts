// Reward types match the inventory's categories (2026-11-29, the owner: "consistency of our inventory categories"). A reward linked to a
// shelf item (Labels) takes its type from that item's category, worked out when the list is read, so it stays right when the item's
// category changes. A reward with no item, or an item whose category has no reward type (Tobacco, none yet), keeps the type HQ picked.
// The same table is in admin/src/lib/rewardTypes.ts.
export const REWARD_TYPES = ['DRINKS', 'ENERGY', 'COFFEE', 'SNACKS', 'CANDY', 'BAKERY', 'JERKY', 'FROZEN_FOODS', 'HOT_FOODS', 'GROCERIES', 'FRESH_FOODS', 'GAS', 'IN_STORE'] as const;

const FROM_INVENTORY: Record<string, string> = {
  'cold beverages': 'DRINKS', 'soda': 'DRINKS', 'soft drinks': 'DRINKS', 'water': 'DRINKS', 'juice': 'DRINKS', 'drinks': 'DRINKS',
  'fountain': 'DRINKS', 'tea': 'DRINKS', 'protein drinks': 'DRINKS',
  'energy drinks': 'ENERGY', 'energy': 'ENERGY',
  'coffee': 'COFFEE', 'hot beverages': 'COFFEE',
  'snacks': 'SNACKS', 'chips': 'SNACKS', 'protein bar': 'SNACKS',
  'candy': 'CANDY', 'gum': 'CANDY', 'mints': 'CANDY', 'gummies': 'CANDY',
  'bakery': 'BAKERY',
  'jerky': 'JERKY',
  'frozen': 'FROZEN_FOODS',
  'hot food': 'HOT_FOODS',
  'groceries': 'GROCERIES', 'grocery': 'GROCERIES', 'grocery staples': 'GROCERIES',
  'fresh food': 'FRESH_FOODS',
};

/** The reward type for an inventory category, or null when that category has none. */
export function rewardTypeForInventory(category?: string | null): string | null {
  return category ? FROM_INVENTORY[category.trim().toLowerCase()] ?? null : null;
}

/** A reward with the type it shows: its item's when it has one that maps, else its own. categoryFollowsItem says which. */
export function withItemType<T extends { category: string; label?: { category: string | null } | null }>(it: T): T & { categoryFollowsItem: boolean } {
  const fromItem = rewardTypeForInventory(it.label?.category);
  return { ...it, category: fromItem ?? it.category, categoryFollowsItem: !!fromItem };
}

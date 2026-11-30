// Reward types, named like the inventory's categories (2026-11-29, the owner: "consistency of our inventory categories").
// A reward linked to a shelf item takes its type from the item's category (the server works it out: backend utils/rewardTypes.ts holds
// the same table). A reward with no item gets a type guessed from its name when HQ adds it (HQ can change it).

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

/** The reward type for an inventory category, or null when that category has none (Tobacco, no category yet). */
export function rewardTypeForInventory(category?: string | null): string | null {
  return category ? FROM_INVENTORY[category.trim().toLowerCase()] ?? null : null;
}

// For a reward with no item: the type from its name. Order matters (Coffee Frazil is Coffee; a plain Frazil is a cold drink).
const RULES: [string, RegExp][] = [
  ['JERKY', /jack link|jerky/],
  ['ENERGY', /monster|red ?bull|venom|celsius|alani|energy/],
  ['COFFEE', /coffee|starbucks|espresso|cold brew|cappuccino/],
  ['FROZEN_FOODS', /blue bell|ice cream|popsicle/],
  ['BAKERY', /honey bun|snack cake|brownie|cookie|donut|doughnut|muffin|pastry|pie\b/],
  ['DRINKS', /soda|coca|coke|pepper|dew|sprite|fountain|frazil|gatorade|bodyarmor|body armor|water|ozarka|faygo|muscle milk|ice\b|drink|tea\b|juice|pepsi/],
  ['CANDY', /candy|gum\b|gummies|gummy|mints?\b|chocolate|snickers/],
  ['SNACKS', /chip|pringles|planters|cashew|peanut|sunflower|gardetto|fritos|doritos|lay'?s|cheetos|bean dip|snack|nuts|popcorn/],
];

export function guessRewardType(title: string): string | null {
  const s = title.toLowerCase();
  for (const [type, re] of RULES) if (re.test(s)) return type;
  return null;
}

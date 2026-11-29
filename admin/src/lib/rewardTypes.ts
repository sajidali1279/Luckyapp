// A reward's product type guessed from its name (2026-11-29). Used to pre-pick the type when HQ adds a new reward (HQ can change it), and
// the same rules sorted the existing rewards once. null: no good guess, so it stays "Other in-store".
const RULES: [string, RegExp][] = [
  ['JERKY', /jack link|jerky/],
  ['ENERGY', /monster|red ?bull|venom|celsius|alani|energy/],
  ['COFFEE', /coffee|frazil|starbucks|espresso|cold brew|cappuccino/],
  ['DRINKS', /soda|coca|coke|pepper|dew|sprite|fountain|gatorade|bodyarmor|body armor|water|ozarka|faygo|muscle milk|ice\b|drink|tea\b|juice|pepsi/],
  ['CANDY', /candy|gum\b|gummies|gummy|honey bun|snack cake|brownie|cookie|blue bell|ice cream|chocolate|snickers/],
  ['SNACKS', /chip|pringles|planters|cashew|peanut|sunflower|gardetto|fritos|doritos|lay'?s|cheetos|bean dip|snack|nuts|popcorn/],
];

export function guessRewardType(title: string): string | null {
  const s = title.toLowerCase();
  for (const [type, re] of RULES) if (re.test(s)) return type;
  return null;
}

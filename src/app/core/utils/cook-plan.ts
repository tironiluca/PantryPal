/**
 * What cooking a recipe takes from the inventory (F10). The recipe's "Cook" button, the meal plan's
 * "Mark Complete" and the "Ready to cook!" chip all use this, so they cannot disagree.
 */

export interface CookIngredient {
  ingredientId: string;
  name: string | null;
  quantity: number;
  unit: string;
}

export interface CookStock {
  id: string;
  quantity: number;
  unit: string;
  expiry?: string | null;
  /** False for a housemate's item, which only they can change. */
  mine: boolean;
}

/**
 * - `enough`: all of it comes from the user's own items
 * - `shared`: there is enough, but only with a housemate's items
 * - `short`: there is some, not enough
 * - `none`: there is nothing
 * - `units`: some of it is in a unit that cannot be compared, such as pieces and grams
 * - `free`: the recipe gives no amount, as in "salt to taste"
 */
export type CookStatus = 'enough' | 'shared' | 'short' | 'none' | 'units' | 'free';

export interface CookLine {
  ingredientId: string;
  name: string;
  needed: number;
  /** The recipe's unit, for `needed` and `have`. */
  unit: string;
  /** All that is there, the housemates' included. */
  have: number;
  /** What each of the user's items loses, in the item's own unit. */
  takes: { id: string; take: number; left: number; unit: string }[];
  /** Items in a unit that cannot be compared. They stay as they are. */
  incomparable: { quantity: number; unit: string }[];
  status: CookStatus;
}

/** A quantity in another unit, or null when the two cannot be compared. */
export type Convert = (quantity: number, from: string, to: string) => number | null;

/** Sums and unit conversions leave tiny remainders; this is far below what anyone measures. */
const EPSILON = 1e-6;
const round = (quantity: number) => Math.round(quantity * 1000) / 1000;

/** @param times how often the recipe is cooked; 1.5 is 6 servings of a recipe for 4 */
export function planCooking(
  ingredients: readonly CookIngredient[],
  stockOf: (ingredientId: string) => readonly CookStock[],
  times: number,
  convert: Convert
): CookLine[] {
  return ingredients.map(({ ingredientId, name, quantity, unit }) => {
    const needed = (quantity || 0) * times;
    const line: CookLine = {
      ingredientId,
      name: name ?? ingredientId,
      needed,
      unit,
      have: 0,
      takes: [],
      incomparable: [],
      status: 'free',
    };
    if (needed <= 0) return line;

    const tolerance = needed * EPSILON;
    let remaining = needed;
    for (const item of [...stockOf(ingredientId)].sort(byExpiry)) {
      if (item.quantity <= 0) continue;
      const amount = convert(item.quantity, item.unit, unit);
      const perUnit = convert(1, unit, item.unit);
      if (amount === null || perUnit === null) {
        line.incomparable.push({ quantity: item.quantity, unit: item.unit });
        continue;
      }
      line.have += amount;
      if (!item.mine || remaining <= tolerance) continue;
      const all = amount <= remaining + tolerance;
      const left = all ? 0 : Math.max(0, round(item.quantity - remaining * perUnit));
      line.takes.push({ id: item.id, take: round(item.quantity - left), left, unit: item.unit });
      remaining = all ? remaining - amount : 0;
    }

    if (remaining <= tolerance) line.status = 'enough';
    else if (line.have + tolerance >= needed) line.status = 'shared';
    else if (line.incomparable.length > 0) line.status = 'units';
    else line.status = line.have > 0 ? 'short' : 'none';
    return line;
  });
}

/** True unless something is certainly missing. An amount that cannot be compared does not count as missing. */
export function canCook(lines: readonly CookLine[]): boolean {
  return lines.every(line => line.status !== 'short' && line.status !== 'none');
}

/** What expires first is used first; items without a date come last. */
function byExpiry(a: CookStock, b: CookStock): number {
  return (a.expiry || '9999').localeCompare(b.expiry || '9999');
}

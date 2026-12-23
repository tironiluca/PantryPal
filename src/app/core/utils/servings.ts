/** The most servings a meal can be planned for. */
export const MAX_PLANNED_SERVINGS = 20;

/**
 * How often a recipe is cooked to feed a number of people. Its ingredients are for all the servings
 * it makes, so 3 people and a recipe for 4 come to 0.75. A recipe that does not say what it makes
 * counts as one serving, and a meal that does not say feeds one. Never 0: that means "to taste".
 */
export function timesToCook(people: number | null | undefined, makes: number | null | undefined): number {
  return (people && people > 0 ? people : 1) / (makes && makes > 0 ? makes : 1);
}

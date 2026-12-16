/**
 * Week arithmetic for the meal plan and the weekly shopping list. Days are
 * local dates; `firstDayOfWeek` is 0 for Sunday, 1 for Monday (as returned by
 * `DateAdapter.getFirstDayOfWeek()`).
 */

/** The date `days` calendar days after `date`, at local midnight. */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Local midnight of the first day of the week that contains `date`. */
export function startOfWeek(date: Date, firstDayOfWeek: number): Date {
  const offset = (date.getDay() - firstDayOfWeek + 7) % 7;
  return addDays(date, -offset);
}

/** Day-of-week indexes (0 = Sunday) in display order, starting on `firstDayOfWeek`. */
export function weekdayOrder(firstDayOfWeek: number): number[] {
  return Array.from({ length: 7 }, (_, i) => (firstDayOfWeek + i) % 7);
}

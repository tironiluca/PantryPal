/**
 * Week arithmetic for the meal plan and the weekly shopping list. Days are
 * local dates; `firstDayOfWeek` is 0 for Sunday, 1 for Monday (as returned by
 * `DateAdapter.getFirstDayOfWeek()`).
 */

/** The date `days` calendar days after `date`, at local midnight. */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** The same day `months` months later, or that month's last day when it is shorter (31 Jan to 28 Feb). */
export function addMonths(date: Date, months: number): Date {
  const [year, month] = [date.getFullYear(), date.getMonth() + months];
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(date.getDate(), lastDay));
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

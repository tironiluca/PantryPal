/**
 * Expiry date helpers shared by inventory, the "Use it up" banner and
 * Meal of the Day, so every screen counts days the same way.
 *
 * Expiry values are stored as `YYYY-MM-DD`. `new Date('YYYY-MM-DD')` reads that
 * as UTC midnight, which lands on the previous local day west of UTC and makes
 * "time until midnight UTC" round down. These helpers read it as a local date
 * and count whole calendar days instead.
 */

const MS_PER_DAY = 86_400_000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Local midnight of the calendar day an expiry value refers to. */
export function expiryDay(expiry: string): Date {
  const dateOnly = DATE_ONLY.exec(expiry);
  const parsed = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(expiry);
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

/**
 * Whole calendar days from `today` to the expiry date, in local time:
 * 0 is today, 1 is tomorrow, negative is past.
 */
export function daysUntilExpiry(expiry: string, today: Date = new Date()): number {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  // Math.round absorbs the hour gained or lost across a daylight-saving change.
  return Math.round((expiryDay(expiry).getTime() - start.getTime()) / MS_PER_DAY);
}

/** `YYYY-MM-DD` for a date in local time (not the UTC date `toISOString` gives). */
export function toLocalDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

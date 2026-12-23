import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { resolveDateLocale } from './locale-date-adapter';

/**
 * Numbers and timestamps as the active language writes them: "1.5" in English,
 * "1,5" in Italian.
 *
 * Angular's own `number` and `date` pipes use `LOCALE_ID`, which is fixed at
 * start-up, so they stay English after a language switch. `npm run lint`
 * rejects them in templates; use `ppNumber`, `ppQuantity` and `ppDateTime`.
 */
@Injectable({ providedIn: 'root' })
export class NumberFormatService {
  private transloco = inject(TranslocoService);
  private numbers = new Map<string, Intl.NumberFormat>();
  private dates = new Map<string, Intl.DateTimeFormat>();

  /** Up to `maxDecimals` decimals, without trailing zeros. */
  number(value: number, maxDecimals = 0, useGrouping = true): string {
    const locale = this.locale();
    const key = `${locale}|${maxDecimals}|${useGrouping}`;
    let format = this.numbers.get(key);
    if (!format) {
      format = new Intl.NumberFormat(locale, { maximumFractionDigits: maxDecimals, useGrouping });
      this.numbers.set(key, format);
    }
    return format.format(value);
  }

  /** A timestamp's date and time in local time, or '' when it is not a date. */
  dateTime(value: string | number | Date): string {
    const date = new Date(value);
    if (isNaN(+date)) return '';
    const locale = this.locale();
    let format = this.dates.get(locale);
    if (!format) {
      format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
      this.dates.set(locale, format);
    }
    return format.format(date);
  }

  /** A `YYYY-MM-DD` day with its weekday, "Mon, Jan 5", or '' when it is not a date. */
  day(value: string): string {
    // A bare date is midnight UTC to Date(), which is the day before west of Greenwich.
    const date = new Date(`${value}T00:00`);
    if (isNaN(+date)) return '';
    const key = `${this.locale()}|day`;
    let format = this.dates.get(key);
    if (!format) {
      format = new Intl.DateTimeFormat(this.locale(), { weekday: 'short', day: 'numeric', month: 'short' });
      this.dates.set(key, format);
    }
    return format.format(date);
  }

  private locale(): string {
    return resolveDateLocale(this.transloco.getActiveLang());
  }
}

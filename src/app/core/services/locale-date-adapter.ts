import { Injectable, Provider, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  DateAdapter,
  MAT_DATE_FORMATS,
  MAT_NATIVE_DATE_FORMATS,
  NativeDateAdapter,
} from '@angular/material/core';
import { TranslocoService } from '@jsverse/transloco';

type DatePart = 'day' | 'month' | 'year';

const ISO_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

/**
 * Regions whose week starts on Sunday in CLDR, for browsers without
 * `Intl.Locale` week info (Firefox). Everything else starts on Monday.
 */
const SUNDAY_FIRST_REGIONS = new Set([
  'US', 'CA', 'MX', 'BR', 'CO', 'PE', 'VE', 'JP', 'KR', 'TW', 'HK', 'MO',
  'PH', 'TH', 'ID', 'IN', 'PK', 'BD', 'IL', 'SA', 'ZA', 'KE', 'PT',
]);

type WeekInfoLocale = Intl.Locale & {
  getWeekInfo?: () => { firstDay: number };
  weekInfo?: { firstDay: number };
};
const NUMERIC_DATE = /^(\d{1,4})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{1,4})\.?$/;

/**
 * The locale dates are shown in for an app language. A browser locale with the
 * same language wins, so English on an en-GB browser shows dd/mm/yyyy; otherwise
 * the bare language is used ("it" is dd/mm/yyyy, "en" is mm/dd/yyyy).
 */
export function resolveDateLocale(
  lang: string,
  browserLocales: readonly string[] = typeof navigator === 'undefined' ? [] : navigator.languages ?? [],
): string {
  const match = browserLocales.find(l => l.split('-')[0].toLowerCase() === lang.toLowerCase());
  return match ?? lang;
}

/**
 * Material's NativeDateAdapter with two fixes:
 *
 * - `parse` reads typed dates in the order the current locale writes them.
 *   The native adapter uses `Date.parse`, which always reads nn/nn/yyyy as
 *   month first, so an Italian "05/12/2026" became 12 May.
 * - `YYYY-MM-DD` strings are local dates. The native adapter reads them as UTC
 *   midnight, which is the previous day west of UTC.
 *
 * The locale follows the active Transloco language, so the datepicker's input
 * format, month names and first day of the week change with the app language.
 * The meal-plan calendar uses the same adapter for its names and week start.
 */
@Injectable()
export class LocaleDateAdapter extends NativeDateAdapter {
  private orderCache = new Map<string, DatePart[]>();

  constructor() {
    super();
    inject(TranslocoService)
      .langChanges$.pipe(takeUntilDestroyed())
      .subscribe(lang => this.setLocale(resolveDateLocale(lang)));
  }

  override parse(value: unknown, parseFormat?: unknown): Date | null {
    if (typeof value !== 'string') {
      return super.parse(value, parseFormat);
    }
    const text = value.trim();
    if (!text) {
      return null;
    }

    const iso = ISO_DATE.exec(text);
    if (iso) {
      return this.localDate(+iso[1], +iso[2], +iso[3]);
    }

    const numeric = NUMERIC_DATE.exec(text);
    if (!numeric) {
      return this.invalid();
    }
    const parts: Partial<Record<DatePart, string>> = {};
    this.dateOrder().forEach((part, i) => (parts[part] = numeric[i + 1]));
    const year = this.fullYear(parts.year!);
    return year === null ? this.invalid() : this.localDate(year, +parts.month!, +parts.day!);
  }

  /**
   * 0 = Sunday. Uses the locale's week info where the browser has it, otherwise
   * the region: Italian is Monday, US English is Sunday.
   */
  override getFirstDayOfWeek(): number {
    let locale: WeekInfoLocale;
    try {
      locale = new Intl.Locale(this.locale) as WeekInfoLocale;
    } catch {
      return 0;
    }
    const info = locale.getWeekInfo?.() ?? locale.weekInfo;
    if (info) {
      return info.firstDay % 7;
    }
    const region = locale.maximize().region;
    return region && SUNDAY_FIRST_REGIONS.has(region) ? 0 : 1;
  }

  /** A date range in the current locale, such as "14–20 dic 2026". */
  formatRange(start: Date, end: Date, options: Intl.DateTimeFormatOptions): string {
    // Format the calendar days, not instants: the same UTC trick the native adapter uses.
    const utc = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dtf = new Intl.DateTimeFormat(this.locale, { ...options, timeZone: 'UTC' });
    return typeof dtf.formatRange === 'function'
      ? dtf.formatRange(utc(start), utc(end))
      : `${dtf.format(utc(start))} – ${dtf.format(utc(end))}`;
  }

  override deserialize(value: unknown): Date | null {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split('-').map(Number);
      return this.localDate(y, m, d);
    }
    return super.deserialize(value);
  }

  /** Day, month and year in the order the current locale writes a numeric date. */
  dateOrder(): DatePart[] {
    let order = this.orderCache.get(this.locale);
    if (!order) {
      order = new Intl.DateTimeFormat(this.locale, { year: 'numeric', month: 'numeric', day: 'numeric' })
        .formatToParts(new Date(2026, 11, 31))
        .map(p => p.type)
        .filter((t): t is DatePart => t === 'day' || t === 'month' || t === 'year');
      if (order.length !== 3) {
        order = ['month', 'day', 'year'];
      }
      this.orderCache.set(this.locale, order);
    }
    return order;
  }

  /** Two-digit years are 20yy; anything other than two or four digits is rejected. */
  private fullYear(text: string): number | null {
    if (text.length === 4) return +text;
    if (text.length === 2) return 2000 + +text;
    return null;
  }

  /** A local-midnight date, or an invalid date when the parts do not exist (31/02). */
  private localDate(year: number, month: number, day: number): Date {
    const date = new Date(year, month - 1, day);
    const exists = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
    return exists ? date : this.invalid();
  }
}

/**
 * Registers {@link LocaleDateAdapter} for every Material datepicker in the app.
 * It can also be injected as `LocaleDateAdapter` for `formatRange`; both
 * tokens give the same instance.
 */
export function provideLocaleDateAdapter(): Provider[] {
  return [
    LocaleDateAdapter,
    { provide: DateAdapter, useExisting: LocaleDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: MAT_NATIVE_DATE_FORMATS },
  ];
}

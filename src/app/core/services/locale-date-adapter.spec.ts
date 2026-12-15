import { TestBed } from '@angular/core/testing';
import { DateAdapter, MAT_DATE_FORMATS, MatDateFormats } from '@angular/material/core';
import { TranslocoService } from '@jsverse/transloco';
import { BehaviorSubject } from 'rxjs';
import { LocaleDateAdapter, provideLocaleDateAdapter, resolveDateLocale } from './locale-date-adapter';

describe('resolveDateLocale', () => {
  it('prefers a browser locale with the same language', () => {
    expect(resolveDateLocale('en', ['it-IT', 'en-GB', 'en-US'])).toBe('en-GB');
    expect(resolveDateLocale('it', ['en-US', 'it-CH'])).toBe('it-CH');
  });

  it('falls back to the bare language', () => {
    expect(resolveDateLocale('it', ['en-US'])).toBe('it');
    expect(resolveDateLocale('en', [])).toBe('en');
  });
});

describe('LocaleDateAdapter', () => {
  let lang$: BehaviorSubject<string>;
  let adapter: LocaleDateAdapter;
  let formats: MatDateFormats;

  const ymd = (d: Date | null) =>
    d && !isNaN(d.getTime()) ? [d.getFullYear(), d.getMonth() + 1, d.getDate()] : d && 'invalid';

  beforeEach(() => {
    lang$ = new BehaviorSubject('en');
    TestBed.configureTestingModule({
      providers: [provideLocaleDateAdapter(), { provide: TranslocoService, useValue: { langChanges$: lang$ } }],
    });
    adapter = TestBed.inject(DateAdapter) as LocaleDateAdapter;
    formats = TestBed.inject(MAT_DATE_FORMATS);
  });

  function useLocale(lang: string, locale: string) {
    lang$.next(lang);
    // Pin the exact locale so the result does not depend on the test browser's languages.
    adapter.setLocale(locale);
  }

  it('is the adapter every datepicker gets', () => {
    expect(adapter).toBeInstanceOf(LocaleDateAdapter);
  });

  it('follows the app language', () => {
    lang$.next('it');
    expect(adapter.locale.split('-')[0]).toBe('it');
    lang$.next('en');
    expect(adapter.locale.split('-')[0]).toBe('en');
  });

  it('reads Italian dates day first and formats them back the same way', () => {
    useLocale('it', 'it');
    expect(adapter.dateOrder()).toEqual(['day', 'month', 'year']);
    expect(ymd(adapter.parse('05/12/2026'))).toEqual([2026, 12, 5]);
    expect(ymd(adapter.parse('5.12.2026'))).toEqual([2026, 12, 5]);
    expect(ymd(adapter.parse('31-12-26'))).toEqual([2026, 12, 31]);
    expect(adapter.format(new Date(2026, 11, 5), formats.display.dateInput)).toBe('05/12/2026');
    expect(adapter.getFirstDayOfWeek()).toBe(1);
  });

  it('reads US English dates month first', () => {
    useLocale('en', 'en-US');
    expect(adapter.dateOrder()).toEqual(['month', 'day', 'year']);
    expect(ymd(adapter.parse('12/05/2026'))).toEqual([2026, 12, 5]);
    expect(adapter.format(new Date(2026, 11, 5), formats.display.dateInput)).toBe('12/5/2026');
  });

  it('reads British English dates day first', () => {
    useLocale('en', 'en-GB');
    expect(ymd(adapter.parse('05/12/2026'))).toEqual([2026, 12, 5]);
  });

  it('reads ISO dates as local dates in any locale', () => {
    useLocale('it', 'it');
    expect(ymd(adapter.parse('2026-12-05'))).toEqual([2026, 12, 5]);
  });

  it('rejects dates that do not exist and text that is not a date', () => {
    useLocale('it', 'it');
    expect(ymd(adapter.parse('31/02/2026'))).toBe('invalid');
    expect(ymd(adapter.parse('05/13/2026'))).toBe('invalid');
    expect(ymd(adapter.parse('05/12/202'))).toBe('invalid');
    expect(ymd(adapter.parse('tomorrow'))).toBe('invalid');
    expect(ymd(adapter.parse('05/12'))).toBe('invalid');
  });

  it('treats empty text as no date', () => {
    expect(adapter.parse('', undefined)).toBeNull();
    expect(adapter.parse('   ', undefined)).toBeNull();
  });

  it('still accepts timestamps', () => {
    const now = Date.now();
    expect(adapter.parse(now, undefined)?.getTime()).toBe(now);
  });

  it('deserializes stored YYYY-MM-DD values as local dates, not UTC midnight', () => {
    const date = adapter.deserialize('2026-12-05');
    expect(ymd(date)).toEqual([2026, 12, 5]);
    expect(date?.getHours()).toBe(0);
  });

  it('leaves other values to the native adapter', () => {
    const d = new Date(2026, 0, 2);
    expect(adapter.deserialize(d)).toBe(d);
    expect(adapter.deserialize('')).toBeNull();
    expect(adapter.deserialize('2026-12-05T10:00:00Z')?.toISOString()).toBe('2026-12-05T10:00:00.000Z');
  });

  describe('getFirstDayOfWeek', () => {
    it('reads the week start from the locale', () => {
      useLocale('en', 'en-US');
      expect(adapter.getFirstDayOfWeek()).toBe(0);
      useLocale('en', 'en-GB');
      expect(adapter.getFirstDayOfWeek()).toBe(1);
      useLocale('it', 'it');
      expect(adapter.getFirstDayOfWeek()).toBe(1);
    });

    it('falls back to the region where the browser has no week info (Firefox)', () => {
      class NoWeekInfo extends Intl.Locale {
        getWeekInfo = undefined;
        get weekInfo() {
          return undefined;
        }
      }
      const original = Intl.Locale;
      (Intl as any).Locale = NoWeekInfo;
      try {
        const firstDay = (locale: string) => {
          adapter.setLocale(locale);
          return adapter.getFirstDayOfWeek();
        };
        expect(firstDay('en-US')).toBe(0);
        expect(firstDay('en')).toBe(0); // maximizes to en-Latn-US
        expect(firstDay('pt-BR')).toBe(0);
        expect(firstDay('it')).toBe(1);
        expect(firstDay('en-AU')).toBe(1);
      } finally {
        (Intl as any).Locale = original;
      }
    });

    it('falls back to Sunday for a locale Intl cannot read', () => {
      adapter.setLocale('not a locale');
      expect(adapter.getFirstDayOfWeek()).toBe(0);
    });
  });

  describe('formatRange', () => {
    const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };

    it('formats a week in the locale, sharing the month and year', () => {
      useLocale('it', 'it');
      expect(adapter.formatRange(new Date(2026, 5, 15), new Date(2026, 5, 21), options)).toMatch(
        /^15\s*[–-]\s*21 giu 2026$/
      );
      useLocale('en', 'en-US');
      expect(adapter.formatRange(new Date(2026, 5, 14), new Date(2026, 5, 20), options)).toMatch(
        /^Jun 14\s*[–-]\s*20, 2026$/
      );
    });

    it('formats calendar days whatever the time of day', () => {
      useLocale('it', 'it');
      expect(
        adapter.formatRange(new Date(2026, 11, 28, 23, 30), new Date(2027, 0, 3, 0, 15), options)
      ).toMatch(/^28 dic 2026\s*[–-]\s*0?3 gen 2027$/);
    });

    it('joins two dates where Intl has no formatRange', () => {
      useLocale('en', 'en-US');
      const original = Intl.DateTimeFormat.prototype.formatRange;
      (Intl.DateTimeFormat.prototype as any).formatRange = undefined;
      try {
        expect(adapter.formatRange(new Date(2026, 5, 14), new Date(2026, 5, 20), options)).toBe(
          'Jun 14, 2026 – Jun 20, 2026'
        );
      } finally {
        Intl.DateTimeFormat.prototype.formatRange = original;
      }
    });
  });
});

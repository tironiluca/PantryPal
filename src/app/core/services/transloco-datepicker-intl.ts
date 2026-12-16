import { Injectable, Provider, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDatepickerIntl } from '@angular/material/datepicker';
import { TranslocoService } from '@jsverse/transloco';

type LabelField = {
  [K in keyof MatDatepickerIntl]: MatDatepickerIntl[K] extends string ? K : never;
}[keyof MatDatepickerIntl];

/** Material's datepicker labels, which are English-only, and the keys that replace them. */
const LABEL_KEYS: Record<LabelField, string> = {
  calendarLabel: 'datepicker.calendar',
  openCalendarLabel: 'datepicker.openCalendar',
  closeCalendarLabel: 'datepicker.closeCalendar',
  prevMonthLabel: 'datepicker.prevMonth',
  nextMonthLabel: 'datepicker.nextMonth',
  prevYearLabel: 'datepicker.prevYear',
  nextYearLabel: 'datepicker.nextYear',
  prevMultiYearLabel: 'datepicker.prevMultiYear',
  nextMultiYearLabel: 'datepicker.nextMultiYear',
  switchToMonthViewLabel: 'datepicker.switchToMonthView',
  switchToMultiYearViewLabel: 'datepicker.switchToMultiYearView',
  startDateLabel: 'datepicker.startDate',
  endDateLabel: 'datepicker.endDate',
  comparisonDateLabel: 'datepicker.comparisonDate',
};

/**
 * The datepicker's own labels (the toggle's "Open calendar", the calendar's
 * arrows and view switches) in the app language. They are relabelled when the
 * language changes, and `changes` tells open datepickers to redraw.
 *
 * Provide it with `provideDatepickerIntl()` on each component that shows a
 * datepicker, not at the root: importing the datepicker package from eager
 * code moves the whole datepicker into the initial bundle (about 200 kB).
 */
@Injectable()
export class TranslocoDatepickerIntl extends MatDatepickerIntl {
  private transloco = inject(TranslocoService);

  constructor() {
    super();
    this.transloco
      .selectTranslation()
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.relabel());
  }

  override formatYearRangeLabel(start: string, end: string): string {
    const key = 'datepicker.yearRange';
    const text = this.transloco.translate(key, { start, end });
    return text === key ? super.formatYearRangeLabel(start, end) : text;
  }

  private relabel(): void {
    const labels = this as unknown as Record<LabelField, string>;
    for (const [field, key] of Object.entries(LABEL_KEYS) as Array<[LabelField, string]>) {
      const text = this.transloco.translate(key);
      // Keep Material's English until the translations have loaded.
      if (text && text !== key) labels[field] = text;
    }
    this.changes.next();
  }
}

/** Datepicker labels in the app language, for a component's `providers`. */
export function provideDatepickerIntl(): Provider {
  return { provide: MatDatepickerIntl, useClass: TranslocoDatepickerIntl };
}

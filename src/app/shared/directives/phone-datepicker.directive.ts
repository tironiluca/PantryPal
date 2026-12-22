import { Directive, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BreakpointObserver } from '@angular/cdk/layout';
import { MatDatepicker } from '@angular/material/datepicker';
import { PHONE_QUERY } from '../../core/utils/breakpoints';

/**
 * Opens a datepicker's calendar as a centred dialog with larger days on phones,
 * where the popup covered the form it belongs to. Applies to every
 * `<mat-datepicker>` in a component that imports it.
 */
@Directive({
  standalone: true,
  // Extends Material's element, so the selector is Material's.
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'mat-datepicker',
})
export class PhoneDatepickerDirective {
  constructor() {
    const datepicker = inject<MatDatepicker<Date>>(MatDatepicker);
    inject(BreakpointObserver)
      .observe(PHONE_QUERY)
      .pipe(takeUntilDestroyed())
      .subscribe(({ matches }) => (datepicker.touchUi = matches));
  }
}

import { Pipe, PipeTransform, inject } from '@angular/core';
import { NumberFormatService } from '../../core/services/number-format.service';
import { PluralService } from '../../core/services/plural.service';

/**
 * `{{ kcal | ppNumber }}`, `{{ grams | ppNumber: 1 }}`: a number in the active
 * language, with up to that many decimals (none by default).
 * Impure, like Transloco's own pipe, so it follows a language change.
 */
@Pipe({ name: 'ppNumber', standalone: true, pure: false })
export class NumberPipe implements PipeTransform {
  private format = inject(NumberFormatService);

  transform(value: number | null | undefined, maxDecimals = 0): string {
    return value == null ? '' : this.format.number(value, maxDecimals);
  }
}

/** `{{ row.quantity | ppQuantity: row.unit }}`: a quantity and its unit label. See PluralService.quantity. */
@Pipe({ name: 'ppQuantity', standalone: true, pure: false })
export class QuantityPipe implements PipeTransform {
  private plural = inject(PluralService);

  transform(quantity: number | null | undefined, unit: string | null | undefined, maxDecimals = 2): string {
    return quantity == null ? '' : this.plural.quantity(quantity, unit ?? '', maxDecimals);
  }
}

/** `{{ profile.createdAt | ppDateTime }}`: a timestamp's date and time in the active language. */
@Pipe({ name: 'ppDateTime', standalone: true, pure: false })
export class DateTimePipe implements PipeTransform {
  private format = inject(NumberFormatService);

  transform(value: string | number | Date | null | undefined): string {
    return value == null ? '' : this.format.dateTime(value);
  }
}

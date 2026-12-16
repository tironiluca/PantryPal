import { Pipe, PipeTransform, inject } from '@angular/core';
import { PluralService } from '../../core/services/plural.service';

/**
 * `{{ row.unit | ppUnit: row.quantity }}`: the short label for a stored unit
 * in the active language. See PluralService.unit.
 */
@Pipe({ name: 'ppUnit', standalone: true, pure: false })
export class UnitPipe implements PipeTransform {
  private plural = inject(PluralService);

  transform(unit: string | null | undefined, count?: number | null): string {
    return unit ? this.plural.unit(unit, count ?? 2) : '';
  }
}

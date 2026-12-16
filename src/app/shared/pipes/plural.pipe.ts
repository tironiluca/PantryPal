import { Pipe, PipeTransform, inject } from '@angular/core';
import { PluralService } from '../../core/services/plural.service';

/**
 * `{{ 'common.itemCount' | ppPlural: rows.length }}`: see PluralService.
 * Impure, like Transloco's own pipe, so it follows a language change.
 */
@Pipe({ name: 'ppPlural', standalone: true, pure: false })
export class PluralPipe implements PipeTransform {
  private plural = inject(PluralService);

  transform(key: string, count: number, params?: Record<string, unknown>): string {
    return this.plural.translate(key, count, params);
  }
}

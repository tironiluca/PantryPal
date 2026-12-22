import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { NumberFormatService } from './number-format.service';

/**
 * Plural messages without a runtime message compiler (U7).
 *
 * A plural key is an object with one entry per CLDR category the language
 * needs, plus `other`:
 *
 *   "itemCount": { "one": "1 item", "other": "{{ count }} items" }
 *
 * `Intl.PluralRules` picks the category for the active language, and a
 * missing category falls back to `other`. `@jsverse/transloco-messageformat`
 * would allow ICU syntax, but it compiles messages with `new Function`, which
 * the Content-Security-Policy does not allow.
 */
@Injectable({ providedIn: 'root' })
export class PluralService {
  private transloco = inject(TranslocoService);
  private numberFormat = inject(NumberFormatService);
  private rules = new Map<string, Intl.PluralRules>();

  /** The message for `count`, with `{{ count }}` and any other params filled in. */
  translate(key: string, count: number, params: Record<string, unknown> = {}): string {
    const lang = this.transloco.getActiveLang();
    const category = this.rulesFor(lang).select(count);
    const translation = this.transloco.getTranslation(lang);
    const full = `${key}.${category}`;
    return this.transloco.translate(full in translation ? full : `${key}.other`, { count, ...params });
  }

  /**
   * The short label for a stored unit (`pcs` reads "pz" in Italian). The stored
   * value never changes; this is display only. A word unit is a plural key, a
   * symbol is a plain one, and an unknown unit (from an imported recipe) is
   * shown as it is.
   */
  unit(unit: string, count = 2): string {
    const key = `units.short.${unit}`;
    const translation = this.transloco.getTranslation(this.transloco.getActiveLang());
    if (`${key}.other` in translation) return this.translate(key, count);
    if (key in translation) return this.transloco.translate(key);
    return unit;
  }

  /**
   * `quantity` and its unit label, with up to two decimals: "1.5 kg", or
   * "1,5 kg" in Italian. No thousands separator: "1500 g".
   */
  quantity(quantity: number, unit: string, maxDecimals = 2): string {
    const rounded = Number(quantity.toFixed(maxDecimals));
    return `${this.numberFormat.number(rounded, maxDecimals, false)} ${this.unit(unit, rounded)}`.trimEnd();
  }

  private rulesFor(lang: string): Intl.PluralRules {
    let rules = this.rules.get(lang);
    if (!rules) {
      rules = new Intl.PluralRules(lang);
      this.rules.set(lang, rules);
    }
    return rules;
  }
}

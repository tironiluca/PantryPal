import { TranslocoService, TranslocoTestingModule, TranslocoTestingOptions } from '@jsverse/transloco';
import { NumberFormatService } from '../app/core/services/number-format.service';
import { PluralService } from '../app/core/services/plural.service';
import en from '../assets/i18n/en.json';
import it from '../assets/i18n/it.json';

/**
 * Transloco for specs, with the app's real translation files (U7). English is
 * active and both languages are loaded before the first test runs, so
 * `translate()` answers synchronously and specs can assert the English text a
 * user sees. A misspelt key fails the spec, because it renders as the key.
 *
 *   TestBed.configureTestingModule({ imports: [translocoTesting()] })
 */
export function translocoTesting(options: Partial<TranslocoTestingOptions> = {}) {
  return TranslocoTestingModule.forRoot({
    langs: { en, it },
    translocoConfig: { availableLangs: ['en', 'it'], defaultLang: 'en', reRenderOnLangChange: true },
    preloadLangs: true,
    ...options,
  });
}

type Translation = Record<string, unknown>;

function flatten(tree: Translation, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [key, value] of Object.entries(tree)) {
    if (value && typeof value === 'object') flatten(value as Translation, `${prefix}${key}.`, out);
    else out[`${prefix}${key}`] = String(value);
  }
  return out;
}

/**
 * A stand-in TranslocoService over the real translation files, for specs that
 * build a service without dependency injection (`Object.create(...)`).
 * `{{ name }}` params are filled in the same way Transloco's default
 * transpiler does; a missing key comes back as the key, as in Transloco.
 */
export function fakeTransloco(lang: 'en' | 'it' = 'en'): TranslocoService {
  const flat = flatten(lang === 'en' ? en : it);
  const fake = {
    translate: (key: string, params: Record<string, unknown> = {}) =>
      (flat[key] ?? key).replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) =>
        name in params ? String(params[name]) : match
      ),
    getActiveLang: () => lang,
    getTranslation: () => flat,
  };
  return fake as unknown as TranslocoService;
}

/** A PluralService over `transloco`, for the same specs. */
export function fakePlural(transloco: TranslocoService = fakeTransloco()): PluralService {
  const numberFormat = Object.create(NumberFormatService.prototype) as NumberFormatService & Record<string, unknown>;
  Object.assign(numberFormat, { transloco, numbers: new Map(), dates: new Map() });
  const plural = Object.create(PluralService.prototype) as PluralService & Record<string, unknown>;
  plural['transloco'] = transloco;
  plural['numberFormat'] = numberFormat;
  plural['rules'] = new Map();
  return plural;
}

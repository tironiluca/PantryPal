import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { PluralService } from './plural.service';
import { PluralPipe } from '../../shared/pipes/plural.pipe';
import { UnitPipe } from '../../shared/pipes/unit.pipe';
import { translocoTesting } from '../../../testing/transloco-testing';

describe('PluralService', () => {
  let plural: PluralService;
  let transloco: TranslocoService;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [translocoTesting()] });
    plural = TestBed.inject(PluralService);
    transloco = TestBed.inject(TranslocoService);
  });

  afterEach(() => vi.restoreAllMocks());

  describe('translate', () => {
    it('picks the English category for the count', () => {
      expect(plural.translate('common.itemCount', 1)).toBe('1 item');
      expect(plural.translate('common.itemCount', 0)).toBe('0 items');
      expect(plural.translate('common.itemCount', 3)).toBe('3 items');
      expect(plural.translate('common.itemCount', 1.5)).toBe('1.5 items');
    });

    it('follows the active language', () => {
      transloco.setActiveLang('it');
      expect(plural.translate('common.itemCount', 1)).toBe('1 articolo');
      expect(plural.translate('common.itemCount', 2)).toBe('2 articoli');
    });

    it('passes extra params through', () => {
      expect(plural.translate('mealPlan.servingsCount', 2)).toContain('2');
    });

    it('falls back to "other" for a category the language has no entry for', () => {
      // A language with a "few" form (Polish, say) and a key that only has one/other.
      vi.spyOn(Intl, 'PluralRules').mockImplementation(function () {
        return { select: () => 'few' } as unknown as Intl.PluralRules;
      } as unknown as typeof Intl.PluralRules);
      const fresh = TestBed.runInInjectionContext(() => new PluralService());

      expect(fresh.translate('common.itemCount', 3)).toBe('3 items');
    });
  });

  describe('unit', () => {
    it('keeps the English short labels', () => {
      expect(plural.unit('pcs', 3)).toBe('pcs');
      expect(plural.unit('tbsp', 1)).toBe('tbsp');
      expect(plural.unit('g', 200)).toBe('g');
    });

    it('translates word units with their plural, and leaves symbols alone', () => {
      transloco.setActiveLang('it');
      expect(plural.unit('pcs', 3)).toBe('pz');
      expect(plural.unit('tbsp', 1)).toBe('cucchiaio');
      expect(plural.unit('tbsp', 2)).toBe('cucchiai');
      expect(plural.unit('cup', 0.5)).toBe('tazze');
      expect(plural.unit('kg', 1)).toBe('kg');
    });

    it('shows an unknown unit (from an imported recipe) as it is', () => {
      expect(plural.unit('pinch', 1)).toBe('pinch');
    });
  });

  it('quantity rounds to two decimals and labels the unit for that amount', () => {
    expect(plural.quantity(1.256, 'kg')).toBe('1.26 kg');
    expect(plural.quantity(2, 'L')).toBe('2 L');
    transloco.setActiveLang('it');
    expect(plural.quantity(1, 'tsp')).toBe('1 cucchiaino');
    expect(plural.quantity(3, 'tsp')).toBe('3 cucchiaini');
  });

  describe('pipes', () => {
    it('ppPlural and ppUnit delegate to the service', () => {
      const [pluralPipe, unitPipe] = TestBed.runInInjectionContext(() => [new PluralPipe(), new UnitPipe()]) as [
        PluralPipe,
        UnitPipe,
      ];
      transloco.setActiveLang('it');

      expect(pluralPipe.transform('common.itemCount', 2)).toBe('2 articoli');
      expect(unitPipe.transform('pcs', 4)).toBe('pz');
      expect(unitPipe.transform('tbsp', null)).toBe('cucchiai');
      expect(unitPipe.transform(undefined)).toBe('');
    });
  });
});

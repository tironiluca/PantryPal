import { TestBed } from '@angular/core/testing';
import { IngredientMatchingService } from './ingredient-matching.service';
import { DbService } from './db.service';

describe('IngredientMatchingService', () => {
  let service: IngredientMatchingService;
  let dbSpy: {
    queryByUser: ReturnType<typeof vi.fn>;
    exec: ReturnType<typeof vi.fn>;
    getCurrentUserId: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    dbSpy = {
      queryByUser: vi.fn().mockReturnValue([]),
      exec: vi.fn(),
      getCurrentUserId: vi.fn().mockReturnValue('user-1'),
    };

    TestBed.configureTestingModule({
      providers: [{ provide: DbService, useValue: dbSpy }],
    });
    service = TestBed.inject(IngredientMatchingService);
  });

  describe('findMatches', () => {
    it('returns an empty array when there are no ingredients to compare against', () => {
      dbSpy.queryByUser.mockReturnValue([]);
      expect(service.findMatches('Tomato')).toEqual([]);
    });

    it('ranks an exact (case/whitespace-insensitive) match first with score 100', () => {
      dbSpy.queryByUser.mockReturnValue([
        { id: 'i1', name: 'Chicken Breast' },
        { id: 'i2', name: '  tomato  ' },
      ]);

      const matches = service.findMatches('Tomato');

      expect(matches[0]).toMatchObject({ ingredientId: 'i2', score: 100, isExactMatch: true });
    });

    it('strips descriptors and quantities before comparing names', () => {
      dbSpy.queryByUser.mockReturnValue([{ id: 'i1', name: 'onion' }]);

      const matches = service.findMatches('2 cups diced onion');

      expect(matches[0]).toMatchObject({ ingredientId: 'i1', isExactMatch: true });
    });

    it('limits the number of returned matches', () => {
      dbSpy.queryByUser.mockReturnValue(
        Array.from({ length: 10 }, (_, i) => ({ id: `i${i}`, name: `ingredient-${i}` }))
      );

      expect(service.findMatches('ingredient-0', 3)).toHaveLength(3);
    });
  });

  describe('mapIngredients', () => {
    it('flags low-confidence matches as needing review', () => {
      dbSpy.queryByUser.mockReturnValue([{ id: 'i1', name: 'Zucchini' }]);

      const [result] = service.mapIngredients(['Completely Unrelated Item']);

      expect(result.needsReview).toBe(true);
    });

    it('does not flag a confident match as needing review', () => {
      dbSpy.queryByUser.mockReturnValue([{ id: 'i1', name: 'Zucchini' }]);

      const [result] = service.mapIngredients(['Zucchini']);

      expect(result.bestMatch?.ingredientId).toBe('i1');
      expect(result.needsReview).toBe(false);
    });

    it('suggests nothing when the closest ingredient has nothing in common', () => {
      dbSpy.queryByUser.mockReturnValue([{ id: 'eggs', name: 'Eggs' }]);
      expect(service.mapIngredients(['flour'])[0]).toMatchObject({ bestMatch: null, needsReview: true });
    });

    it('suggests an ingredient that shares a word, for review', () => {
      dbSpy.queryByUser.mockReturnValue([{ id: 'eggs', name: 'Eggs' }, { id: 'flour', name: 'Flour' }]);
      const [result] = service.mapIngredients(['all-purpose flour']);
      expect(result.bestMatch?.ingredientId).toBe('flour');
      expect(result.needsReview).toBe(true);
    });

    it('flags as needing review when there are no ingredients at all', () => {
      dbSpy.queryByUser.mockReturnValue([]);

      const [result] = service.mapIngredients(['Anything']);

      expect(result.bestMatch).toBeNull();
      expect(result.needsReview).toBe(true);
    });
  });

  describe('parseIngredientList', () => {
    it('splits a newline-separated list', () => {
      expect(service.parseIngredientList('flour\nsugar\neggs')).toEqual([
        'flour',
        'sugar',
        'eggs',
      ]);
    });

    it('splits a comma-separated single line', () => {
      expect(service.parseIngredientList('flour, sugar, eggs')).toEqual([
        'flour',
        'sugar',
        'eggs',
      ]);
    });

    it('ignores blank lines', () => {
      expect(service.parseIngredientList('flour\n\nsugar\n')).toEqual(['flour', 'sugar']);
    });
  });

  describe('createIngredientFromImport', () => {
    it('capitalizes the name and inserts it via db.exec', () => {
      const id = service.createIngredientFromImport('red bell pepper', 'cat-1');

      expect(id).toMatch(/^ing-/);
      expect(dbSpy.exec).toHaveBeenCalledTimes(1);
      const [sql, params] = dbSpy.exec.mock.calls[0];
      expect(sql).toContain('INSERT INTO ingredients');
      expect(params[1]).toBe('Red Bell Pepper');
      expect(params[2]).toBe('cat-1');
    });

    it.each([
      ['crème fraîche', 'Crème Fraîche'],
      ["farina d'avena", "Farina D'avena"],
      ['émincé', 'Émincé'],
    ])('capitalizes words, not letters after an accent: %s', (name, stored) => {
      service.createIngredientFromImport(name);
      expect(dbSpy.exec.mock.calls[0][1][1]).toBe(stored);
    });
  });
});

import { TestBed } from '@angular/core/testing';
import { DietAdviceService } from './diet-advice.service';
import { DbService } from './db.service';
import { AuthService } from './auth.service';
import { NutritionService, DailyNutritionSummary, NutritionGoals } from './nutrition.service';
import { toLocalDateString } from '../utils/expiry';

describe('DietAdviceService', () => {
  let service: DietAdviceService;
  let dbSpy: {
    query: ReturnType<typeof vi.fn>;
    queryByUser: ReturnType<typeof vi.fn>;
    getRecipeIngredients: ReturnType<typeof vi.fn>;
    getInventoryForIngredient: ReturnType<typeof vi.fn>;
    getExpiringInventory: ReturnType<typeof vi.fn>;
    getRecipesUsingIngredients: ReturnType<typeof vi.fn>;
  };
  let authSpy: { getCurrentUserId: ReturnType<typeof vi.fn> };
  let nutritionSpy: { getRecipeNutrition: ReturnType<typeof vi.fn> };

  const goals: NutritionGoals = {
    userId: 'user-1',
    dailyKcalGoal: 2000,
    proteinGoal: 100,
    carbsGoal: 250,
    fatGoal: 65,
    fiberGoal: 25,
    trackFiber: true,
  };

  const emptySummary: DailyNutritionSummary = {
    date: '2026-01-01',
    totalKcal: 0,
    totalProtein: 0,
    totalCarbs: 0,
    totalFat: 0,
    totalFiber: 0,
    totalSugar: 0,
    totalSodium: 0,
  };

  beforeEach(() => {
    dbSpy = {
      query: vi.fn().mockReturnValue([]),
      queryByUser: vi.fn().mockReturnValue([]),
      getRecipeIngredients: vi.fn().mockReturnValue([]),
      getInventoryForIngredient: vi.fn().mockReturnValue([]),
      getExpiringInventory: vi.fn().mockReturnValue([]),
      getRecipesUsingIngredients: vi.fn().mockReturnValue([]),
    };
    authSpy = { getCurrentUserId: vi.fn().mockReturnValue(null) };
    nutritionSpy = { getRecipeNutrition: vi.fn() };

    TestBed.configureTestingModule({
      providers: [
        { provide: DbService, useValue: dbSpy },
        { provide: AuthService, useValue: authSpy },
        { provide: NutritionService, useValue: nutritionSpy },
      ],
    });
    service = TestBed.inject(DietAdviceService);
  });

  describe('generateAdvice', () => {
    it('computes remaining macros as goal minus consumed, floored at zero', () => {
      const summary: DailyNutritionSummary = {
        ...emptySummary,
        totalKcal: 1500,
        totalProtein: 120, // already over the goal
        totalCarbs: 100,
        totalFat: 20,
      };

      const advice = service.generateAdvice(summary, goals);

      expect(advice.remainingKcal).toBe(500);
      expect(advice.remainingProtein).toBe(0); // clamped, not negative
      expect(advice.remainingCarbs).toBe(150);
      expect(advice.remainingFat).toBe(45);
    });

    it('returns no recipe suggestions for an unauthenticated (guest) user', () => {
      authSpy.getCurrentUserId.mockReturnValue(null);

      const advice = service.generateAdvice(emptySummary, goals);

      expect(advice.suggestedRecipes).toEqual([]);
      expect(dbSpy.query).not.toHaveBeenCalled();
    });

    it('warns when the calorie goal has been exceeded by more than 10%', () => {
      const summary: DailyNutritionSummary = { ...emptySummary, totalKcal: 2300 };

      const advice = service.generateAdvice(summary, goals);

      expect(advice.insights).toContainEqual({ key: 'nutrition.tips.caloriesOver', params: { kcal: 300 } });
    });

    it('flags low protein intake relative to the goal', () => {
      const summary: DailyNutritionSummary = { ...emptySummary, totalKcal: 1900, totalProtein: 20 };

      const advice = service.generateAdvice(summary, goals);

      expect(advice.insights).toContainEqual({ key: 'nutrition.tips.proteinLow', params: { grams: 80 } });
    });

    it('falls back to an encouraging message when nothing stands out', () => {
      // kcal/protein/carbs all comfortably mid-range, fiber tracking disabled:
      // none of the specific insight conditions should fire.
      const summary: DailyNutritionSummary = {
        ...emptySummary,
        totalKcal: 1400, // 70% of goal
        totalProtein: 80, // 80% of goal
        totalCarbs: 100, // 40% of goal
      };

      const advice = service.generateAdvice(summary, { ...goals, trackFiber: false });

      expect(advice.insights).toEqual([{ key: 'nutrition.tips.balanced' }]);
    });

    it.each([[6, 'breakfast'], [10, 'lunch'], [14, 'dinner'], [20, 'snack']])('at %i:00 it is time for %s', (hour, meal) => {
      vi.useFakeTimers({ now: new Date(2026, 0, 15, hour) });
      expect(service.generateAdvice(emptySummary, goals).mealTypeRecommendation).toBe(meal);
      vi.useRealTimers();
    });

    describe('tips', () => {
      const tips = (summary: Partial<DailyNutritionSummary>, changed: Partial<NutritionGoals> = {}, hour = 12) => {
        vi.useFakeTimers({ now: new Date(2026, 0, 15, hour) });
        const { insights } = service.generateAdvice({ ...emptySummary, ...summary }, { ...goals, trackFiber: false, ...changed });
        vi.useRealTimers();
        return insights.map(({ key, params }) => [key.replace('nutrition.tips.', ''), ...Object.values(params ?? {})]);
      };
      const fine = { totalKcal: 1500, totalProtein: 80, totalCarbs: 200, totalFiber: 20 };

      it('says how much is left in the afternoon, not before', () => {
        expect(tips({ ...fine, totalKcal: 800 }, {}, 15)).toEqual([['caloriesLeft', 1200]]);
        expect(tips({ ...fine, totalKcal: 800 }, {}, 11)).toEqual([['balanced']]);
      });

      it('says when a goal is met', () => {
        expect(tips({ ...fine, totalKcal: 1900, totalProtein: 100 })).toEqual([['caloriesOnTrack'], ['proteinMet']]);
      });

      it('warns about many carbohydrates and little fibre', () => {
        expect(tips({ ...fine, totalCarbs: 330 })).toEqual([['carbsHigh']]);
        expect(tips({ ...fine, totalFiber: 5 }, { trackFiber: true })).toEqual([['fiberLow']]);
      });

      it('says nothing about a goal that is not set', () => {
        expect(tips(emptySummary, { dailyKcalGoal: 0, proteinGoal: 0, carbsGoal: 0 }, 15)).toEqual([['balanced']]);
      });
    });

    describe('suggested recipes', () => {
      const nutrition = (energyKcal: number, share = 1) => ({ energyKcal, proteinG: 50 * share, carbsG: 100 * share, fatG: 30 * share });
      const suggest = (recipes: object[], values: Record<string, unknown>) => {
        authSpy.getCurrentUserId.mockReturnValue('user-1');
        dbSpy.queryByUser.mockReturnValue(recipes);
        nutritionSpy.getRecipeNutrition.mockImplementation((id: string) => values[id] ?? null);
        return service.generateAdvice({ ...emptySummary, totalKcal: 1200 }, goals).suggestedRecipes;
      };

      it('compares one serving, not the whole pot, with what is left for the day', () => {
        // 800 kcal are left. A stew of 2800 kcal for 4 is 700 kcal each.
        const suggestions = suggest(
          [{ id: 'snack', name: 'Snack', servings: 1 }, { id: 'stew', name: 'Stew', servings: 4 }],
          { snack: nutrition(100, 0.1), stew: nutrition(2800, 4) }
        );
        expect(suggestions[0]).toMatchObject({ recipeName: 'Stew', perServing: true, energyKcal: 700, proteinG: 50, carbsG: 100, fatG: 30 });
        expect(suggestions[0].fitScore).toBeGreaterThan(suggestions[1].fitScore);
      });

      it('takes the whole recipe when it does not say how many it serves', () => {
        expect(suggest([{ id: 'a', name: 'A', servings: null }], { a: nutrition(500) })[0]).toMatchObject({ energyKcal: 500, perServing: false });
      });

      it('leaves out recipes without nutrition and keeps the best five', () => {
        const ids = ['1', '2', '3', '4', '5', '6', '7'];
        const suggestions = suggest(
          ids.map(id => ({ id, name: id, servings: 1 })),
          { 1: nutrition(0), 3: nutrition(300), 4: nutrition(400), 5: nutrition(500), 6: nutrition(600), 7: nutrition(700), 2: nutrition(200) }
        );
        expect(suggestions.map(r => r.recipeId)).toEqual(['7', '6', '5', '4', '3']);
      });

      it('scores a recipe lower the further it goes over what is left', () => {
        const [fits, over, far] = suggest(
          [{ id: 'far', name: 'far' }, { id: 'over', name: 'over' }, { id: 'fits', name: 'fits' }],
          { fits: nutrition(800), over: nutrition(1000), far: nutrition(5000) }
        );
        expect([fits.recipeId, over.recipeId, far.recipeId]).toEqual(['fits', 'over', 'far']);
        expect(far.fitScore).toBeGreaterThanOrEqual(0);
      });
    });
  });

  describe('getIngredientAvailability', () => {
    it('returns 100 when a recipe has no ingredients to check', () => {
      dbSpy.getRecipeIngredients.mockReturnValue([]);
      expect(service.getIngredientAvailability('recipe-1', 'user-1')).toBe(100);
    });

    it('computes the percentage of ingredients currently in stock', () => {
      dbSpy.getRecipeIngredients.mockReturnValue([{ ingredientId: 'a' }, { ingredientId: 'b' }]);
      dbSpy.getInventoryForIngredient
        .mockReturnValueOnce([{ id: 'inv-a' }])
        .mockReturnValueOnce([]);

      expect(service.getIngredientAvailability('recipe-1', 'user-1')).toBe(50);
    });
  });

  describe('getUseItUpSuggestions', () => {
    it('returns empty suggestions when nothing is expiring soon', () => {
      authSpy.getCurrentUserId.mockReturnValue('user-1');
      dbSpy.getExpiringInventory.mockReturnValue([]);

      const result = service.getUseItUpSuggestions(3);

      expect(result).toEqual({ expiringItems: [], matchedRecipes: [] });
    });

    it('counts local calendar days, so an item due in 2 days says 2', () => {
      const inDays = (n: number) => {
        const d = new Date();
        d.setDate(d.getDate() + n);
        return toLocalDateString(d);
      };
      authSpy.getCurrentUserId.mockReturnValue('user-1');
      dbSpy.getRecipesUsingIngredients.mockReturnValue([]);
      dbSpy.getExpiringInventory.mockReturnValue([
        { id: 'past', ingredientId: 'g1', expiry: inDays(-1), name: 'Old' },
        { id: 'today', ingredientId: 'g2', expiry: inDays(0), name: 'Milk' },
        { id: 'two', ingredientId: 'g3', expiry: inDays(2), name: 'Spinach' },
        { id: 'three', ingredientId: 'g4', expiry: inDays(3), name: 'Eggs' },
        { id: 'four', ingredientId: 'g5', expiry: inDays(4), name: 'Rice' },
      ]);

      const result = service.getUseItUpSuggestions(3);

      expect(result.expiringItems.map(i => [i.id, i.daysLeft])).toEqual([
        ['today', 0],
        ['two', 2],
        ['three', 3],
      ]);
    });

    it('puts the three recipes that use most of it first', () => {
      const expiry = toLocalDateString(new Date());
      dbSpy.getExpiringInventory.mockReturnValue([{ id: 'i1', ingredientId: 'milk', name: 'Milk', expiry }, { id: 'i2', ingredientId: 'milk', name: 'Milk', expiry }]);
      dbSpy.getRecipesUsingIngredients.mockReturnValue(
        [1, 3, 2, 1].map((count, i) => ({ id: `r${i}`, name: `R${i}`, matchedIngredientIds: Array(count).fill('x') }))
      );
      expect(service.getUseItUpSuggestions().matchedRecipes.map(r => [r.recipeId, r.matchCount])).toEqual([['r1', 3], ['r2', 2], ['r0', 1]]);
      expect(dbSpy.getRecipesUsingIngredients).toHaveBeenCalledWith(['milk']);
    });

    it('falls back to the typed name stored as ingredientId when no ingredient row exists', () => {
      authSpy.getCurrentUserId.mockReturnValue('user-1');
      dbSpy.getRecipesUsingIngredients.mockReturnValue([]);
      dbSpy.getExpiringInventory.mockReturnValue([
        { id: 'i1', ingredientId: 'Spinach', expiry: toLocalDateString(new Date()), name: null },
      ]);

      expect(service.getUseItUpSuggestions(3).expiringItems[0].name).toBe('Spinach');
    });
  });
});

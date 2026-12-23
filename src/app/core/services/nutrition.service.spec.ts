import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { insertRow, realDb } from '../../../testing/real-db';
import { NutritionService } from './nutrition.service';
import { DataEventsService } from './data-events.service';
import { DbService } from './db.service';
import { AuthService } from './auth.service';
import { ProductsService } from './products.service';

describe('NutritionService', () => {
  let service: NutritionService;
  let dbSpy: {
    query: ReturnType<typeof vi.fn>;
    exec: ReturnType<typeof vi.fn>;
    getRecipeNutritionIngredients: ReturnType<typeof vi.fn>;
    getNutritionLogs: ReturnType<typeof vi.fn>;
    getNutritionGoals: ReturnType<typeof vi.fn>;
  };
  let authSpy: { getCurrentUserId: ReturnType<typeof vi.fn> };
  let productsSpy: { byBarcode: ReturnType<typeof vi.fn>; searchByName: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    dbSpy = {
      query: vi.fn().mockReturnValue([]),
      exec: vi.fn(),
      getRecipeNutritionIngredients: vi.fn().mockReturnValue([]),
      getNutritionLogs: vi.fn().mockReturnValue([]),
      getNutritionGoals: vi.fn().mockReturnValue(undefined),
    };
    authSpy = { getCurrentUserId: vi.fn().mockReturnValue('user-1') };
    productsSpy = { byBarcode: vi.fn(), searchByName: vi.fn() };

    TestBed.configureTestingModule({
      providers: [
        { provide: DbService, useValue: dbSpy },
        { provide: AuthService, useValue: authSpy },
        { provide: ProductsService, useValue: productsSpy },
      ],
    });
    service = TestBed.inject(NutritionService);
  });

  describe('getRecipeNutrition', () => {
    it('returns null when the recipe has no ingredients', () => {
      dbSpy.getRecipeNutritionIngredients.mockReturnValue([]);
      expect(service.getRecipeNutrition('recipe-1')).toBeNull();
    });

    it('scales per-100g nutrition values by the ingredient weight in grams', () => {
      dbSpy.getRecipeNutritionIngredients.mockReturnValue([
        { quantity: 200, unit: 'g', energyKcal: 100, proteinG: 10, carbsG: 20, fatG: 5, fiberG: 2, sugarG: 1, sodiumMg: 50 },
      ]);

      const result = service.getRecipeNutrition('recipe-1');

      expect(result).toEqual({
        energyKcal: 200, // 100 kcal/100g * 200g
        proteinG: 20,
        carbsG: 40,
        fatG: 10,
        fiberG: 4,
        sugarG: 2,
        sodiumMg: 100,
      });
    });

    it('converts non-gram weight units before scaling', () => {
      dbSpy.getRecipeNutritionIngredients.mockReturnValue([
        { quantity: 1, unit: 'kg', energyKcal: 100, proteinG: 10, carbsG: 20, fatG: 5 },
      ]);

      const result = service.getRecipeNutrition('recipe-1');

      // 1kg == 1000g == 10x the 100g reference amount
      expect(result?.energyKcal).toBe(1000);
      expect(result?.proteinG).toBe(100);
    });

    it('skips ingredients measured in non-convertible units (e.g. pcs)', () => {
      dbSpy.getRecipeNutritionIngredients.mockReturnValue([
        { quantity: 200, unit: 'g', energyKcal: 100, proteinG: 10, carbsG: 0, fatG: 0 },
        { quantity: 2, unit: 'pcs', energyKcal: 9999, proteinG: 9999, carbsG: 9999, fatG: 9999 },
      ]);

      const result = service.getRecipeNutrition('recipe-1');

      expect(result?.energyKcal).toBe(200);
      expect(result?.proteinG).toBe(20);
    });

    it('sums nutrition across multiple ingredients', () => {
      dbSpy.getRecipeNutritionIngredients.mockReturnValue([
        { quantity: 100, unit: 'g', energyKcal: 50, proteinG: 5, carbsG: 5, fatG: 5 },
        { quantity: 100, unit: 'g', energyKcal: 30, proteinG: 3, carbsG: 3, fatG: 3 },
      ]);

      const result = service.getRecipeNutrition('recipe-1');

      expect(result?.energyKcal).toBe(80);
      expect(result?.proteinG).toBe(8);
    });
  });

  describe('getDailyNutrition', () => {
    it('returns an empty summary for a guest (unauthenticated) user', () => {
      authSpy.getCurrentUserId.mockReturnValue(null);

      const summary = service.getDailyNutrition('2026-01-01');

      expect(summary).toEqual({
        date: '2026-01-01',
        totalKcal: 0,
        totalProtein: 0,
        totalCarbs: 0,
        totalFat: 0,
        totalFiber: 0,
        totalSugar: 0,
        totalSodium: 0,
      });
      expect(dbSpy.query).not.toHaveBeenCalled();
    });

    it('aggregates logged meals for the day', () => {
      dbSpy.getNutritionLogs.mockReturnValue([
        { totalKcal: 500, totalProtein: 30, totalCarbs: 40, totalFat: 10, totalFiber: 5, totalSugar: 8, totalSodium: 300 },
        { totalKcal: 300, totalProtein: 20, totalCarbs: 20, totalFat: 5, totalFiber: 2, totalSugar: 4, totalSodium: 200 },
      ]);

      const summary = service.getDailyNutrition('2026-01-01');

      expect(summary.totalKcal).toBe(800);
      expect(summary.totalProtein).toBe(50);
      expect(summary.goals).toBeUndefined();
    });

    it('computes percentage-of-goal fields when goals are set', () => {
      dbSpy.getNutritionLogs.mockReturnValue([
        { totalKcal: 1000, totalProtein: 50, totalCarbs: 100, totalFat: 30 },
      ]);
      dbSpy.getNutritionGoals.mockReturnValue({
        userId: 'user-1',
        dailyKcalGoal: 2000,
        proteinGoal: 100,
        carbsGoal: 200,
        fatGoal: 60,
        trackFiber: 0,
        trackSugar: 0,
        trackSodium: 0,
      });

      const summary = service.getDailyNutrition('2026-01-01');

      expect(summary.percentKcal).toBe(50);
      expect(summary.percentProtein).toBe(50);
      expect(summary.percentCarbs).toBe(50);
      expect(summary.percentFat).toBe(50);
    });
  });

  describe('getGoals', () => {
    it('returns null for a guest (unauthenticated) user', () => {
      authSpy.getCurrentUserId.mockReturnValue(null);
      expect(service.getGoals()).toBeNull();
    });

    it('returns null when no goals row exists', () => {
      dbSpy.getNutritionGoals.mockReturnValue(undefined);
      expect(service.getGoals()).toBeNull();
    });

    it('coerces stored 0/1 tracking flags to booleans', () => {
      dbSpy.getNutritionGoals.mockReturnValue({
        userId: 'user-1',
        dailyKcalGoal: 2000,
        proteinGoal: 100,
        carbsGoal: 200,
        fatGoal: 60,
        trackFiber: 1,
        trackSugar: 0,
        trackSodium: 1,
      });

      const goals = service.getGoals();

      expect(goals?.trackFiber).toBe(true);
      expect(goals?.trackSugar).toBe(false);
      expect(goals?.trackSodium).toBe(true);
    });
  });

  describe('setGoals', () => {
    it('throws when called without an authenticated user', () => {
      authSpy.getCurrentUserId.mockReturnValue(null);
      expect(() => service.setGoals({ dailyKcalGoal: 2000, proteinGoal: 100, carbsGoal: 200, fatGoal: 60 })).toThrow();
    });

    it('inserts a new row when no goals exist yet', () => {
      dbSpy.getNutritionGoals.mockReturnValue(undefined); // getGoals() -> no existing row

      service.setGoals({ dailyKcalGoal: 2000, proteinGoal: 100, carbsGoal: 200, fatGoal: 60 });

      expect(dbSpy.exec).toHaveBeenCalledTimes(1);
      expect(dbSpy.exec.mock.calls[0][0]).toContain('INSERT INTO nutrition_goals');
    });
  });

  describe('getPresetGoals', () => {
    it('returns the weight_loss preset', () => {
      expect(service.getPresetGoals('weight_loss')).toMatchObject({ dailyKcalGoal: 1500, goalType: 'weight_loss' });
    });

    it('falls back to the default goals for an unknown preset', () => {
      expect(service.getPresetGoals('unknown')).toEqual(service.getPresetGoals('nonexistent'));
    });
  });

  describe('product lookups', () => {
    const nutriments = { 'energy-kcal_100g': 370, proteins_100g: 13, carbohydrates_100g: 60, fat_100g: 7, fiber_100g: 10, sugars_100g: 1, sodium_100g: 0.005 };
    const oats = { energyKcal: 370, proteinG: 13, carbsG: 60, fatG: 7, fiberG: 10, sugarG: 1, sodiumMg: 5 };

    beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
    afterEach(() => vi.restoreAllMocks());

    it('reads the values per 100 g, with sodium in milligrams', async () => {
      productsSpy.byBarcode.mockReturnValue(of({ status: 1, product: { nutriments } }));
      await expect(service.getNutritionByBarcode('8001234567890')).resolves.toEqual(oats);
    });

    it('has nothing for a product that is unknown, has no values, or cannot be fetched', async () => {
      productsSpy.byBarcode.mockReturnValueOnce(of({ status: 0 }));
      await expect(service.getNutritionByBarcode('1')).resolves.toBeNull();
      productsSpy.byBarcode.mockReturnValueOnce(of({ status: 1, product: {} }));
      await expect(service.getNutritionByBarcode('1')).resolves.toBeNull();
      productsSpy.byBarcode.mockReturnValueOnce(throwError(() => new Error('offline')));
      await expect(service.getNutritionByBarcode('1')).resolves.toBeNull();
    });

    it('names each search result, and leaves out those without values', async () => {
      productsSpy.searchByName.mockReturnValue(
        of({ products: [{ product_name: 'Rolled oats', nutriments }, { product_name: 'No values' }, { generic_name: 'Oat flakes', nutriments }, { nutriments }] })
      );
      const results = await service.getNutritionByName('oats');
      expect(results).toEqual(['Rolled oats', 'Oat flakes', 'oats'].map(productName => ({ ...oats, productName })));
    });

    it('has no search results when there are none or the search fails', async () => {
      productsSpy.searchByName.mockReturnValueOnce(of({ products: [] }));
      await expect(service.getNutritionByName('oats')).resolves.toBeNull();
      productsSpy.searchByName.mockReturnValueOnce(throwError(() => new Error('offline')));
      await expect(service.getNutritionByName('oats')).resolves.toBeNull();
    });
  });
});

describe('NutritionService (real SQLite schema)', () => {
  const ME = 'user-1';
  const own = { userId: ME, createdAt: '2026-01-01', updatedAt: '2026-01-01' };
  const breakfast = { date: '2026-03-10', mealType: 'breakfast', recipeId: 'porridge', servings: 1 } as const;
  let db: DbService;
  let service: NutritionService;

  beforeEach(async () => {
    db = await realDb(ME, [{ provide: ProductsService, useValue: {} }]);
    db.setHouseholdMembers(['user-2']);
    insertRow(db, 'ingredients', { id: 'oats', name: 'Oats', ...own });
    insertRow(db, 'ingredients', { id: 'theirs', name: 'Rice', ...own, userId: 'user-2' });
    insertRow(db, 'recipes', { id: 'porridge', name: 'Porridge', ...own });
    insertRow(db, 'recipe_ingredients', { recipeId: 'porridge', ingredientId: 'oats', quantity: 50, unit: 'g', ...own });
    service = TestBed.inject(NutritionService);
  });

  const log = (id: string, date: string, kcal: number, userId = ME) =>
    insertRow(db, 'nutrition_logs', {
      id, userId, date, recipeId: 'porridge', mealType: 'lunch', servings: 1,
      totalKcal: kcal, totalProtein: 10, totalCarbs: 20, totalFat: 5, createdAt: `${date}T12:00:00Z`,
    });

  it('stores the values of an ingredient, and logs a meal from them', () => {
    service.updateIngredientNutrition('oats', { energyKcal: 370, proteinG: 13, carbsG: 60, fatG: 7 });
    expect(service.getRecipeNutrition('porridge')).toEqual(expect.objectContaining({ energyKcal: 185, proteinG: 6.5 }));

    const id = service.logMeal({ ...breakfast, servings: 2 });
    expect(service.getDailyNutrition('2026-03-10')).toEqual(expect.objectContaining({ totalKcal: 370, totalProtein: 13 }));

    service.deleteLog(id);
    expect(service.getLogsForRange('2026-03-10', '2026-03-10')).toEqual([]);
  });

  it('logs the share of the recipe that was eaten', () => {
    service.updateIngredientNutrition('oats', { energyKcal: 370, proteinG: 13, carbsG: 60, fatG: 7 });
    insertRow(db, 'recipes', { id: 'pot', name: 'Porridge for four', servings: 4, ...own });
    insertRow(db, 'recipe_ingredients', { recipeId: 'pot', ingredientId: 'oats', quantity: 200, unit: 'g', ...own });

    service.logMeal({ ...breakfast, recipeId: 'pot' });
    expect(service.getDailyNutrition('2026-03-10')).toEqual(expect.objectContaining({ totalKcal: 185, totalProtein: 6.5 }));
  });

  it("does not change a housemate's ingredient", () => {
    expect(() => service.updateIngredientNutrition('theirs', { energyKcal: 1, proteinG: 1, carbsG: 1, fatG: 1 })).toThrow();
  });

  it('cannot log a recipe without ingredients', () => {
    insertRow(db, 'recipes', { id: 'empty', name: 'Empty', ...own });
    expect(() => service.logMeal({ ...breakfast, recipeId: 'empty' })).toThrow('Could not calculate nutrition');
  });

  describe('what one serving holds', () => {
    const porridge = (ingredientId: string, quantity: number, unit: string) =>
      insertRow(db, 'recipe_ingredients', { recipeId: 'porridge', ingredientId, quantity, unit, ...own });

    beforeEach(() => {
      for (const id of ['eggs', 'honey', 'salt']) insertRow(db, 'ingredients', { id, name: id, ...own });
    });

    it('names what could not be counted, but not what goes in "to taste"', () => {
      service.updateIngredientNutrition('oats', { energyKcal: 370, proteinG: 13, carbsG: 60, fatG: 7 });
      service.updateIngredientNutrition('eggs', { energyKcal: 155, proteinG: 13, carbsG: 1, fatG: 11 });
      porridge('eggs', 2, 'pcs'); // Pieces have no weight.
      porridge('honey', 10, 'g'); // No nutrition data.
      porridge('salt', 0, 'pcs');

      const { perServing, uncounted } = service.servingNutrition('porridge');
      expect(perServing).toEqual(expect.objectContaining({ energyKcal: 185 }));
      expect(uncounted).toEqual(['eggs', 'honey']);
    });

    it('is unknown when nothing could be counted, and then nothing is logged', () => {
      expect(service.servingNutrition('porridge')).toEqual({ perServing: null, uncounted: ['Oats'] });
      expect(() => service.logMeal(breakfast)).toThrow('Could not calculate nutrition');
      expect(service.entries('2026-03-10')).toEqual([]);
    });
  });

  describe('a planned meal', () => {
    beforeEach(() => service.updateIngredientNutrition('oats', { energyKcal: 370, proteinG: 13, carbsG: 60, fatG: 7 }));

    it('has one entry, however often it is completed', () => {
      service.logMeal({ ...breakfast, mealPlanId: 'm1' });
      service.logMeal({ ...breakfast, mealPlanId: 'm1', servings: 0.5 });
      service.logMeal({ ...breakfast, mealPlanId: 'm2' });
      service.logMeal(breakfast);
      expect(service.getDailyNutrition('2026-03-10').totalKcal).toBe(92.5 + 185 + 185);
    });

    it('takes its entry with it when it is not complete after all', () => {
      const removed: unknown[] = [];
      TestBed.inject(DataEventsService).on('nutrition_logs').subscribe(event => removed.push(event.operation));
      service.logMeal({ ...breakfast, mealPlanId: 'm1' });
      service.logMeal(breakfast);

      expect(service.unlogMeal('m1')).toBe(true);
      expect(service.unlogMeal('m1')).toBe(false);
      expect(service.getDailyNutrition('2026-03-10').totalKcal).toBe(185);
      expect(removed).toEqual(['delete']);
    });
  });

  it("lists a day's entries with the recipe's name, also after the recipe was deleted", () => {
    service.updateIngredientNutrition('oats', { energyKcal: 370, proteinG: 13, carbsG: 60, fatG: 7 });
    service.logMeal(breakfast);
    service.logMeal({ ...breakfast, date: '2026-03-11' });
    db.softDelete('recipes', 'porridge');
    expect(service.entries('2026-03-10')).toEqual([
      expect.objectContaining({ recipeName: 'Porridge', mealType: 'breakfast', servings: 1, totalKcal: 185 }),
    ]);
  });

  it('saves goals once and then changes them', () => {
    const goals = { ...service.getPresetGoals('muscle_gain'), trackFiber: true };
    const events: string[] = [];
    TestBed.inject(DataEventsService).on('nutrition_goals').subscribe(event => events.push(event.operation));
    service.setGoals(goals);
    service.setGoals({ ...goals, dailyKcalGoal: 2600, trackFiber: false, trackSodium: true });
    expect(events).toEqual(['create', 'update']);
    expect(db.query('SELECT userId FROM nutrition_goals')).toHaveLength(1);
    expect(service.getGoals()).toEqual(
      expect.objectContaining({ dailyKcalGoal: 2600, goalType: 'muscle_gain', trackFiber: false, trackSodium: true })
    );
  });

  describe('getWeeklySummary', () => {
    // The zone comes from outside: see `TZ` in vitest.config.mts.
    it('covers the seven days from its start', () => {
      const report = service.getWeeklySummary('2026-03-23');
      expect(report.dailySummaries.map(day => day.date)).toEqual([
        '2026-03-23', '2026-03-24', '2026-03-25', '2026-03-26', '2026-03-27', '2026-03-28', '2026-03-29',
      ]);
      expect(report.endDate).toBe('2026-03-29');
    });

    it('averages the days with something logged, and counts those near the goal', () => {
      service.setGoals({ dailyKcalGoal: 2000, proteinGoal: 50, carbsGoal: 200, fatGoal: 60 });
      log('a', '2026-03-23', 1900);
      log('b', '2026-03-25', 1000);
      log('c', '2026-03-25', 100);
      log('before', '2026-03-22', 9000);

      const report = service.getWeeklySummary('2026-03-23');
      expect(report).toEqual(
        expect.objectContaining({ daysTracked: 2, avgKcal: 1500, avgProtein: 15, avgCarbs: 30, avgFat: 7.5, goalAdherencePercent: 50 })
      );
    });

    it('is all zeros without anything logged', () => {
      expect(service.getWeeklySummary('2026-03-23')).toEqual(
        expect.objectContaining({ daysTracked: 0, avgKcal: 0, goalAdherencePercent: 0 })
      );
    });
  });
});

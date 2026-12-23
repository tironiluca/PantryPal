import { isToBuy, MealPlanService } from './meal-plan.service';
import { UnitConverterService } from './unit-converter.service';

function bare(): MealPlanService & Record<string, any> {
  const service = Object.create(MealPlanService.prototype) as MealPlanService & Record<string, any>;
  service['units'] = new UnitConverterService();
  return service;
}

function recipeLookup(recipes: Record<string, { name: string; steps: string }>) {
  return (id: string) => recipes[id];
}

describe('MealPlanService', () => {
  describe('plan lookups', () => {
    it('enriches meal plans for a date with their recipe name and steps', () => {
      const service = bare();
      service.db = {
        queryByUser: vi.fn(() => [
          { id: 'm1', recipeId: 'r1', date: '2026-06-01' },
        ]),
        getRecipe: vi.fn(recipeLookup({ r1: { name: 'Pasta', steps: 'Boil' } })),
      };

      const result = service.getPlanForDate('2026-06-01');

      expect(service.db.queryByUser).toHaveBeenCalledWith('meal_plans', 'date = ?', ['2026-06-01']);
      expect(result).toEqual([
        { id: 'm1', recipeId: 'r1', date: '2026-06-01', recipeName: 'Pasta', recipeSteps: 'Boil' },
      ]);
    });

    it('queries an inclusive date range', () => {
      const service = bare();
      service.db = {
        queryByUser: vi.fn(() => []),
        getRecipe: vi.fn(),
      };

      service.getPlanForDateRange('2026-06-01', '2026-06-07');

      expect(service.db.queryByUser).toHaveBeenCalledWith(
        'meal_plans',
        'date >= ? AND date <= ?',
        ['2026-06-01', '2026-06-07']
      );
    });

    it('computes a 7-day window for the week view', () => {
      const service = bare();
      const queryByUser = vi.fn(() => []);
      service.db = { queryByUser, getRecipe: vi.fn() };

      service.getPlanForWeek(new Date(2026, 5, 1));

      expect(queryByUser).toHaveBeenCalledWith(
        'meal_plans',
        'date >= ? AND date <= ?',
        ['2026-06-01', '2026-06-07']
      );
    });
  });

  describe('addMeal', () => {
    it('throws when no user is authenticated', () => {
      const service = bare();
      service.auth = { getCurrentUserId: () => null };

      expect(() => service.addMeal('2026-06-01', 'dinner', 'r1')).toThrow(
        'User must be authenticated to add meal plans'
      );
    });

    it('inserts a new meal plan row and returns it', () => {
      const service = bare();
      service.auth = { getCurrentUserId: () => 'u1' };
      service.db = { exec: vi.fn() };

      const plan = service.addMeal('2026-06-01', 'dinner', 'r1', 2, 'extra spicy');

      expect(plan).toMatchObject({
        userId: 'u1',
        date: '2026-06-01',
        mealType: 'dinner',
        recipeId: 'r1',
        servings: 2,
        notes: 'extra spicy',
        completed: false,
        version: 1,
        isDeleted: false,
      });
      expect(service.db.exec).toHaveBeenCalledTimes(1);
      const [sql, params] = service.db.exec.mock.calls[0];
      expect(sql).toContain('INSERT INTO meal_plans');
      expect(params).toEqual([
        plan.id,
        'u1',
        '2026-06-01',
        'dinner',
        'r1',
        2,
        'extra spicy',
        0,
        1,
        0,
        plan.createdAt,
        plan.updatedAt,
      ]);
    });

    it('defaults servings to 1 and notes to an empty string', () => {
      const service = bare();
      service.auth = { getCurrentUserId: () => 'u1' };
      service.db = { exec: vi.fn() };

      const plan = service.addMeal('2026-06-01', 'breakfast', 'r1');

      expect(plan.servings).toBe(1);
      expect(plan.notes).toBe('');
    });
  });

  describe('updateMeal', () => {
    it('throws when the meal plan does not exist', () => {
      const service = bare();
      service.db = { getCurrentUserId: () => 'u1', getMealPlan: vi.fn(() => undefined), canModify: () => true };

      expect(() => service.updateMeal('missing', { servings: 2 })).toThrow('Meal plan missing not found');
    });

    it('refuses to change a meal plan shared by another household member', () => {
      const service = bare();
      service.db = {
        getCurrentUserId: () => 'u1',
        getMealPlan: vi.fn(() => ({ id: 'm1', userId: 'u2' })),
        canModify: vi.fn(() => false),
        exec: vi.fn(),
      };

      expect(() => service.updateMeal('m1', { servings: 2 })).toThrow('only they can change it');
      expect(service.db.exec).not.toHaveBeenCalled();
    });

    it('is a no-op when no fields are provided', () => {
      const service = bare();
      service.db = {
        getCurrentUserId: () => 'u1',
        getMealPlan: vi.fn(() => ({ id: 'm1', userId: 'u1' })),
        canModify: () => true,
        exec: vi.fn(),
      };

      service.updateMeal('m1', {});

      expect(service.db.exec).not.toHaveBeenCalled();
    });

    it('builds an update statement for only the provided fields', () => {
      const service = bare();
      service.db = {
        getCurrentUserId: () => 'u1',
        getMealPlan: vi.fn(() => ({ id: 'm1', userId: 'u1' })),
        canModify: () => true,
        exec: vi.fn(),
      };

      service.updateMeal('m1', { servings: 4, completed: true });

      expect(service.db.exec).toHaveBeenCalledTimes(1);
      const [sql, params] = service.db.exec.mock.calls[0];
      expect(sql).toBe(
        'UPDATE meal_plans SET servings = ?, completed = ?, updatedAt = ?, version = version + 1 WHERE id = ?'
      );
      expect(params).toEqual([4, 1, expect.any(String), 'm1']);
    });
  });

  describe('removeMeal / markAsCompleted', () => {
    it('soft-deletes the meal plan row', () => {
      const service = bare();
      service.db = { softDelete: vi.fn() };

      service.removeMeal('m1');

      expect(service.db.softDelete).toHaveBeenCalledWith('meal_plans', 'm1');
    });

    it('delegates markAsCompleted to updateMeal', () => {
      const service = bare();
      service.updateMeal = vi.fn();

      service.markAsCompleted('m1');
      expect(service.updateMeal).toHaveBeenCalledWith('m1', { completed: true });

      service.markAsCompleted('m1', false);
      expect(service.updateMeal).toHaveBeenCalledWith('m1', { completed: false });
    });
  });

  describe('getShoppingListForPeriod', () => {
    it('returns an empty list when there are no meal plans', () => {
      const service = bare();
      service.db = { queryByUser: vi.fn(() => []), getRecipe: vi.fn() };

      expect(service.getShoppingListForPeriod('2026-06-01', '2026-06-07')).toEqual([]);
    });

    it('aggregates quantities across meals, counting a recipe without servings as one', () => {
      const service = bare();
      service.db = {
        queryByUser: vi.fn(() => [
          { id: 'm1', recipeId: 'r1', servings: 2, date: '2026-06-01' },
          { id: 'm2', recipeId: 'r2', servings: 1, date: '2026-06-02' },
        ]),
        getRecipe: vi.fn(recipeLookup({ r1: { name: 'Soup' }, r2: { name: 'Salad' } } as any)),
        getRecipeIngredients: vi.fn((recipeId: string) =>
          recipeId === 'r1'
            ? [{ ingredientId: 'carrot', quantity: 2, unit: 'pcs' }]
            : [{ ingredientId: 'carrot', quantity: 1, unit: 'pcs' }]
        ),
        getIngredientsByIds: vi.fn(() => [{ id: 'carrot', name: 'Carrot' }]),
        getIngredientInventory: vi.fn(() => ({ inventory: [{ quantity: 3, unit: 'pcs' }] })),
      };

      const list = service.getShoppingListForPeriod('2026-06-01', '2026-06-07');

      expect(list).toEqual([
        {
          ingredientId: 'carrot',
          ingredientName: 'Carrot',
          totalQuantity: 5, // 2*2 (soup) + 1*1 (salad)
          unit: 'pcs',
          inventoryQuantity: 3,
          needed: 2,
          mealPlans: ['Soup', 'Salad'],
        },
      ]);
    });

    const listFor = (options: {
      plans?: Record<string, unknown>[];
      recipes: Record<string, { quantity: number; unit: string }>;
      stock?: { quantity: number; unit: string }[];
    }) => {
      const service = bare();
      const plans = options.plans ?? Object.keys(options.recipes).map(recipeId => ({ id: recipeId, recipeId, servings: 1 }));
      service.db = {
        queryByUser: vi.fn(() => plans),
        getRecipe: vi.fn((id: string) => ({ id, name: id })),
        getRecipeIngredients: vi.fn((id: string) => [{ ingredientId: 'rice', ...options.recipes[id] }]),
        getIngredientsByIds: vi.fn(() => [{ id: 'rice', name: 'Rice' }]),
        getIngredientInventory: vi.fn(() => ({ inventory: options.stock ?? [] })),
      };
      return service.getShoppingListForPeriod('2026-06-01', '2026-06-07');
    };

    it('scales each recipe to the people its meal feeds before adding up', () => {
      // Two recipes that share an ingredient (#18).
      const service = bare();
      service.db = {
        queryByUser: vi.fn(() => [
          { id: 'm1', recipeId: 'a', servings: 3, date: '2026-06-01' },
          { id: 'm2', recipeId: 'b', servings: 1, date: '2026-06-02' },
        ]),
        getRecipe: vi.fn((id: string) => (id === 'a' ? { name: 'Pasta A', servings: 4 } : { name: 'Pasta B', servings: 2 })),
        getRecipeIngredients: vi.fn((id: string) => [{ ingredientId: 'pasta', quantity: id === 'a' ? 400 : 180, unit: 'g' }]),
        getIngredientsByIds: vi.fn(() => [{ id: 'pasta', name: 'Pasta' }]),
        getIngredientInventory: vi.fn(() => ({ inventory: [{ quantity: 350, unit: 'g' }] })),
      };

      expect(service.getShoppingListForPeriod('2026-06-01', '2026-06-07')).toEqual([
        expect.objectContaining({ totalQuantity: 390, inventoryQuantity: 350, needed: 40, mealPlans: ['Pasta A', 'Pasta B'] }),
      ]);
    });

    it('adds up and compares amounts in different units', () => {
      const recipes = { risotto: { quantity: 300, unit: 'g' }, pudding: { quantity: 1, unit: 'kg' } };
      expect(listFor({ recipes, stock: [{ quantity: 1, unit: 'kg' }] })).toEqual([
        expect.objectContaining({ unit: 'g', totalQuantity: 1300, inventoryQuantity: 1000, needed: 300, mealPlans: ['risotto', 'pudding'] }),
      ]);
      expect(listFor({ recipes: { risotto: { quantity: 300, unit: 'g' } }, stock: [{ quantity: 1, unit: 'KG' }] })[0].needed).toBe(0);
    });

    it('keeps amounts that cannot be added up on lines of their own', () => {
      const recipes = { risotto: { quantity: 300, unit: 'g' }, arancini: { quantity: 2, unit: 'pcs' } };
      const list = listFor({ recipes, stock: [{ quantity: 500, unit: 'g' }] });
      expect(list.map(line => [line.unit, line.totalQuantity, line.needed])).toEqual([['g', 300, 0], ['pcs', 2, 2]]);
    });

    it('needs nothing for a meal that is already cooked', () => {
      const plans = [{ id: 'm', recipeId: 'risotto', servings: 1, completed: 1 }];
      expect(listFor({ plans, recipes: { risotto: { quantity: 300, unit: 'g' } } })).toEqual([]);
    });

    it('does not ask for the crumbs a conversion leaves', () => {
      expect(listFor({ recipes: { cake: { quantity: 1, unit: 'cup' } }, stock: [{ quantity: 236.588, unit: 'ml' }] })[0].needed).toBe(0);
    });

    describe('an ingredient "to taste"', () => {
      const toTaste = { quantity: 0, unit: 'pcs' };

      it('is something to buy only when there is none, in whatever unit', () => {
        const [none] = listFor({ recipes: { soup: toTaste } });
        expect([none.totalQuantity, none.inventoryQuantity, isToBuy(none)]).toEqual([0, 0, true]);
        const [there] = listFor({ recipes: { soup: toTaste }, stock: [{ quantity: 0, unit: 'g' }, { quantity: 0.4, unit: 'kg' }] });
        expect([there.totalQuantity, there.inventoryQuantity, there.unit, isToBuy(there)]).toEqual([0, 0.4, 'kg', false]);
      });

      it.each([
        ['before', { soup: toTaste, cake: { quantity: 300, unit: 'g' } }],
        ['after', { cake: { quantity: 300, unit: 'g' }, soup: toTaste }],
      ])('goes with an amount that another recipe asks for: %s', (_order, recipes) => {
        const list = listFor({ recipes });
        expect(list).toEqual([expect.objectContaining({ totalQuantity: 300, unit: 'g', needed: 300 })]);
        expect([...list[0].mealPlans].sort()).toEqual(['cake', 'soup']);
        expect(isToBuy(list[0])).toBe(true);
      });
    });

    it('ignores inventory in a different unit when computing the shortage', () => {
      const service = bare();
      service.db = {
        queryByUser: vi.fn(() => [{ id: 'm1', recipeId: 'r1', servings: 1, date: '2026-06-01' }]),
        getRecipe: vi.fn(recipeLookup({ r1: { name: 'Soup' } } as any)),
        getRecipeIngredients: vi.fn(() => [{ ingredientId: 'flour', quantity: 500, unit: 'g' }]),
        getIngredientsByIds: vi.fn(() => [{ id: 'flour', name: 'Flour' }]),
        getIngredientInventory: vi.fn(() => ({ inventory: [{ quantity: 2, unit: 'pcs' }] })),
      };

      const [item] = service.getShoppingListForPeriod('2026-06-01', '2026-06-07');

      expect(item.inventoryQuantity).toBe(0);
      expect(item.needed).toBe(500);
    });
  });

  describe('getPlansGroupedByDate', () => {
    it('groups meal plans by their date', () => {
      const service = bare();
      service.db = {
        queryByUser: vi.fn(() => [
          { id: 'm1', date: '2026-06-01', recipeId: 'r1' },
          { id: 'm2', date: '2026-06-01', recipeId: 'r2' },
          { id: 'm3', date: '2026-06-02', recipeId: 'r1' },
        ]),
        getRecipe: vi.fn(() => undefined),
      };

      const grouped = service.getPlansGroupedByDate('2026-06-01', '2026-06-07');

      expect(grouped.get('2026-06-01')?.map((p: any) => p.id)).toEqual(['m1', 'm2']);
      expect(grouped.get('2026-06-02')?.map((p: any) => p.id)).toEqual(['m3']);
    });
  });
});

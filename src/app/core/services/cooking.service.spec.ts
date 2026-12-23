import { TestBed } from '@angular/core/testing';
import { insertRow, realDb } from '../../../testing/real-db';
import { AuthService } from './auth.service';
import { CookingService } from './cooking.service';
import { DataEvent, DataEventsService } from './data-events.service';
import { DbService } from './db.service';
import { EatenMeal } from './nutrition.service';
import { ProductsService } from './products.service';

const ME = 'user-1';
const AT = '2026-01-01T00:00:00.000Z';

describe('CookingService (real SQLite schema)', () => {
  let db: DbService;
  let cooking: CookingService;
  let events: DataEvent[];

  const stock = () =>
    Object.fromEntries(
      db.query<any>('SELECT id, quantity FROM inventory').map(row => [row.id, row.quantity])
    );
  const own = { userId: ME, createdAt: AT, updatedAt: AT, syncedAt: AT };

  beforeEach(async () => {
    db = await realDb(ME, [
      { provide: AuthService, useValue: { getCurrentUserId: () => ME } },
      { provide: ProductsService, useValue: {} },
    ]);
    db.setHouseholdMembers(['user-2']);
    insertRow(db, 'ingredients', { id: 'rice', name: 'Rice', ...own });
    insertRow(db, 'ingredients', { id: 'milk', name: 'Milk', ...own });
    insertRow(db, 'recipes', { id: 'pudding', name: 'Rice pudding', servings: 4, ...own });
    insertRow(db, 'recipe_ingredients', {
      recipeId: 'pudding',
      ingredientId: 'rice',
      quantity: 200,
      unit: 'g',
      ...own,
    });
    insertRow(db, 'recipe_ingredients', {
      recipeId: 'pudding',
      ingredientId: 'milk',
      quantity: 1,
      unit: 'l',
      ...own,
    });
    insertRow(db, 'inventory', {
      id: 'my-rice',
      ingredientId: 'rice',
      quantity: 1,
      unit: 'kg',
      minRestock: 0,
      ...own,
    });
    insertRow(db, 'inventory', {
      id: 'my-milk',
      ingredientId: 'milk',
      quantity: 1,
      unit: 'L',
      minRestock: 0,
      ...own,
    });
    insertRow(db, 'inventory', {
      id: 'their-milk',
      ingredientId: 'milk',
      quantity: 3,
      unit: 'l',
      minRestock: 0,
      ...own,
      userId: 'user-2',
    });
    insertRow(db, 'meal_plans', {
      id: 'meal',
      date: '2026-01-05',
      mealType: 'dinner',
      recipeId: 'pudding',
      servings: 1,
      completed: 0,
      ...own,
    });
    cooking = TestBed.inject(CookingService);
    events = [];
    TestBed.inject(DataEventsService)
      .on('inventory', 'meal_plans', 'nutrition_logs')
      .subscribe(event => events.push(event));
  });

  it('plans without changing anything', () => {
    expect(cooking.plan('pudding', 1.5).map(line => [line.name, line.needed, line.status])).toEqual(
      [
        ['Milk', 1.5, 'shared'],
        ['Rice', 300, 'enough'],
      ]
    );
    expect(cooking.canCook('pudding')).toBe(true);
    expect(stock()).toEqual({ 'my-rice': 1, 'my-milk': 1, 'their-milk': 3 });
    expect(events).toEqual([]);
  });

  it("takes the ingredients, leaves the housemate's, and queues the change", () => {
    const open = cooking.cook('pudding', 1.5);

    expect(open.map(line => line.name)).toEqual(['Milk']);
    expect(stock()).toEqual({ 'my-rice': 0.7, 'my-milk': 0, 'their-milk': 3 });
    expect(
      db
        .getChangedRecords('inventory')
        .map(row => row.id)
        .sort()
    ).toEqual(['my-milk', 'my-rice']);
    expect(db.getMealPlan('meal').completed).toBe(0);
    expect(events.map(event => event.table)).toEqual(['inventory']);
  });

  it('uses up what expires first, and then has nothing left to take there', () => {
    insertRow(db, 'inventory', {
      id: 'old-rice',
      ingredientId: 'rice',
      quantity: 150,
      unit: 'g',
      expiry: '2026-01-10',
      minRestock: 0,
      ...own,
    });
    cooking.cook('pudding', 1);
    expect(stock()).toEqual(
      expect.objectContaining({ 'old-rice': 0, 'my-rice': 0.95, 'my-milk': 0 })
    );
    expect(cooking.plan('pudding').flatMap(line => line.takes.map(take => take.id))).toEqual([
      'my-rice',
    ]);
  });

  it('marks the planned meal complete in the same step', () => {
    cooking.cook('pudding', 1, 'meal');
    expect(db.getMealPlan('meal').completed).toBe(1);
    // The plan still says how often it was planned: a fraction would be refused by the server.
    expect(db.getMealPlan('meal').servings).toBe(1);
    expect(events.map(event => event.table)).toEqual(['inventory', 'meal_plans']);
  });

  it('takes nothing when the meal cannot be marked', () => {
    expect(() => cooking.cook('pudding', 1, 'no-such-meal')).toThrow();
    expect(stock()).toEqual({ 'my-rice': 1, 'my-milk': 1, 'their-milk': 3 });
    expect(events).toEqual([]);
  });

  describe('with what was eaten', () => {
    const eaten: EatenMeal = { date: '2026-01-05', mealType: 'dinner', recipeId: 'pudding', servings: 1, mealPlanId: 'meal' };
    const logged = () => db.query<any>('SELECT date, mealType, servings, totalKcal FROM nutrition_logs');
    const calories = (kcal: number | null) =>
      db.exec("UPDATE ingredients SET energyKcal = ? WHERE id = 'rice'", [kcal]);

    beforeEach(() => calories(360));

    it('logs it together with the cooking, and says so when all is saved', () => {
      let seen = -1;
      TestBed.inject(DataEventsService).on('nutrition_logs').subscribe(() => {
        // Not in the middle of the transaction: a listener may write.
        seen = db.transaction(() => logged().length);
      });
      cooking.cook('pudding', 1, 'meal', eaten);
      // 200 g of rice for 4: 720 kcal, and one serving was eaten.
      expect(logged()).toEqual([{ date: '2026-01-05', mealType: 'dinner', servings: 1, totalKcal: 180 }]);
      expect(events.map(event => event.table)).toEqual(['inventory', 'meal_plans', 'nutrition_logs']);
      expect(seen).toBe(1);
    });

    it('changes nothing at all when it cannot be logged', () => {
      calories(null);
      expect(() => cooking.cook('pudding', 1, 'meal', eaten)).toThrow();
      expect(() => cooking.finish('meal', eaten)).toThrow();
      expect(stock()).toEqual({ 'my-rice': 1, 'my-milk': 1, 'their-milk': 3 });
      expect(db.getMealPlan('meal').completed).toBe(0);
      expect(events).toEqual([]);
    });

    it('can leave the inventory alone, with or without a planned meal', () => {
      cooking.finish('meal', eaten);
      cooking.finish('meal', eaten); // Once more, after it was marked incomplete.
      expect(db.getMealPlan('meal').completed).toBe(1);
      expect(logged()).toHaveLength(1);
      cooking.finish(undefined, { ...eaten, mealPlanId: undefined });
      expect(logged()).toHaveLength(2);
      expect(stock()).toEqual({ 'my-rice': 1, 'my-milk': 1, 'their-milk': 3 });

      events.length = 0;
      cooking.finish('meal');
      expect(events.map(event => event.table)).toEqual(['meal_plans']);
    });
  });
});

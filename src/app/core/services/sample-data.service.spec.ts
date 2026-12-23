import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { insertRow, realDb } from '../../../testing/real-db';
import { fakeTransloco } from '../../../testing/transloco-testing';
import { DataEvent, DataEventsService } from './data-events.service';
import { DbService } from './db.service';
import { SampleDataService } from './sample-data.service';

const ME = 'user-1';
const AT = '2026-01-01T00:00:00.000Z';
const en = (key: string) => fakeTransloco().translate(key) as string;
const TABLES = ['ingredients', 'inventory', 'recipes', 'recipe_ingredients', 'meal_plans'] as const;

describe('SampleDataService (real SQLite schema)', () => {
  let db: DbService;
  let service: SampleDataService;
  let translate: (key: string) => string;

  async function open(userId = ME) {
    db = await realDb(userId, [
      { provide: TranslocoService, useValue: { translate: (key: string) => translate(key) } },
    ]);
    service = TestBed.inject(SampleDataService);
  }

  const live = (table: string) =>
    db.query<any>(`SELECT * FROM ${table} WHERE COALESCE(isDeleted, 0) = 0`);
  const counts = () => TABLES.map(table => live(table).length);
  const own = { userId: ME, createdAt: AT, updatedAt: AT };

  beforeEach(async () => {
    translate = en;
    await open();
  });

  describe('isNewAccount', () => {
    it('is true for an empty account, also with the "Eggs" older versions added', () => {
      expect(service.isNewAccount()).toBe(true);
      insertRow(db, 'ingredients', { id: 'ing-eggs', name: 'Eggs', ...own });
      insertRow(db, 'ingredients', { id: `ing-eggs-${ME}`, name: 'Eggs', ...own });
      expect(service.isNewAccount()).toBe(true);
    });

    it.each([
      ['ingredients', { id: 'i', name: 'Leek' }],
      ['recipes', { id: 'r', name: 'Soup' }],
      ['inventory', { id: 'v', ingredientId: 'i', quantity: 1, unit: 'g', minRestock: 0 }],
    ])('is false once there is something in %s', (table, row) => {
      insertRow(db, table, { ...row, ...own });
      expect(service.isNewAccount()).toBe(false);
    });

    it("is false when a housemate's pantry shows here", () => {
      db.setHouseholdMembers(['user-2']);
      insertRow(db, 'recipes', { id: 'r', name: 'Soup', ...own, userId: 'user-2' });
      expect(service.isNewAccount()).toBe(false);
    });
  });

  describe('add', () => {
    it('adds a linked pantry that belongs to the user and is queued for sync', () => {
      service.add();

      expect(counts()).toEqual([7, 7, 2, 7, 2]);
      for (const table of TABLES) {
        expect(db.getChangedRecords(table)).toHaveLength(live(table).length);
      }
      // Every link leads to a row that exists.
      const ids = (table: string) => new Set(live(table).map(r => r.id));
      expect(live('inventory').every(r => ids('ingredients').has(r.ingredientId))).toBe(true);
      expect(
        live('recipe_ingredients').every(
          r => ids('ingredients').has(r.ingredientId) && ids('recipes').has(r.recipeId)
        )
      ).toBe(true);
      // Each sample meal is its whole recipe.
      const makes = new Map(live('recipes').map(r => [r.id, r.servings]));
      expect(live('meal_plans').every(r => r.servings === makes.get(r.recipeId))).toBe(true);
      expect(JSON.parse(live('recipes')[0].steps)).toHaveLength(3);
    });

    it('never uses an id another account could have', async () => {
      const allIds = () =>
        ['ingredients', 'inventory', 'recipes', 'meal_plans'].flatMap(table =>
          live(table).map(r => r.id)
        );
      service.add();
      const mine = allIds();
      await open('user-2');
      service.add();
      expect(allIds().filter(id => mine.includes(id))).toEqual([]);
    });

    it('adds the same rows on a second device or a second tap, not copies', () => {
      service.add();
      service.add();
      expect(counts()).toEqual([7, 7, 2, 7, 2]);
    });

    it('tells open screens', () => {
      const events: DataEvent[] = [];
      TestBed.inject(DataEventsService)
        .on(...TABLES)
        .subscribe(e => events.push(e));
      service.add();
      expect(events.map(e => e.table).sort()).toEqual([...TABLES].sort());
    });

    it('leaves nothing behind when it fails half-way', () => {
      translate = key => {
        if (key === 'sample.omelette.name') throw new Error('boom');
        return en(key);
      };
      expect(() => service.add()).toThrow('boom');
      expect(counts()).toEqual([0, 0, 0, 0, 0]);
    });
  });

  describe('remove', () => {
    it('takes everything out as deletions that sync, and can be undone by adding again', () => {
      service.add();
      expect(service.hasSamples()).toBe(true);
      const pushed = () =>
        TABLES.forEach(table =>
          db.exec(
            `UPDATE ${table} SET syncedAt = '2026-01-02T00:00:00.000Z', updatedAt = '2026-01-02T00:00:00.000Z'`
          )
        );
      const queued = () =>
        TABLES.map(table => db.getChangedRecords(table).map(row => row.isDeleted));
      const all = (deleted: number) => [7, 7, 2, 7, 2].map(count => Array(count).fill(deleted));
      pushed();
      expect(queued()).toEqual(TABLES.map(() => []));

      service.remove();
      expect(queued()).toEqual(all(1));

      expect(counts()).toEqual([0, 0, 0, 0, 0]);
      expect(service.hasSamples()).toBe(false);
      expect(service.isNewAccount()).toBe(true);
      expect(db.query('SELECT id FROM inventory WHERE isDeleted = 1')).toHaveLength(7);

      pushed();
      service.add();
      expect(counts()).toEqual([7, 7, 2, 7, 2]);
      expect(queued()).toEqual(all(0));
    });

    it("keeps the user's own rows, and the samples those need", () => {
      service.add();
      const sample = (key: string) => `sample-${key}-${ME}`;
      insertRow(db, 'ingredients', { id: 'leek', name: 'Leek', ...own });
      insertRow(db, 'inventory', {
        id: 'my-rice',
        ingredientId: sample('rice'),
        quantity: 2,
        unit: 'kg',
        minRestock: 0,
        ...own,
      });
      insertRow(db, 'recipes', { id: 'my-soup', name: 'Soup', ...own });
      insertRow(db, 'recipe_ingredients', {
        recipeId: 'my-soup',
        ingredientId: sample('milk'),
        quantity: 1,
        unit: 'l',
        ...own,
      });
      insertRow(db, 'meal_plans', {
        id: 'my-meal',
        date: '2026-01-01',
        mealType: 'dinner',
        recipeId: sample('omelette'),
        servings: 1,
        ...own,
      });

      service.remove();

      const names = (table: string) =>
        live(table)
          .map(r => r.name)
          .sort();
      expect(live('inventory').map(r => r.id)).toEqual(['my-rice']);
      expect(live('meal_plans').map(r => r.id)).toEqual(['my-meal']);
      expect(names('recipes')).toEqual(['Cheese omelette', 'Soup']);
      // Rice for the item, milk for the soup and the omelette, eggs and parmesan for the omelette.
      expect(names('ingredients')).toEqual(['Eggs', 'Leek', 'Milk', 'Parmesan', 'Rice']);
      // Nothing is left that a second tap would remove, so the notice goes away.
      expect(service.hasSamples()).toBe(false);
    });

    it("never touches a housemate's samples", () => {
      service.add();
      db.exec("UPDATE inventory SET userId = 'user-2'");
      service.remove();
      expect(live('inventory')).toHaveLength(7);
    });
  });
});

import { webcrypto } from 'node:crypto';
import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { insertRow, realDb } from '../../../testing/real-db';
import { fakeTransloco } from '../../../testing/transloco-testing';
import { BACKUP_TABLES, BackupTable, backupColumns } from '../utils/backup-format';
import { BackupService, RestoreNeedsSyncError } from './backup.service';
import { DataEventsService } from './data-events.service';
import { DB_TABLE_COLUMNS, DbService } from './db.service';
import { SampleDataService } from './sample-data.service';
import { SyncService } from './sync.service';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const AT = '2026-01-01T00:00:00.000Z';

function syncMock(success = true) {
  return { isSyncing: vi.fn(() => false), syncNow: vi.fn(async () => ({ success, errors: success ? [] : ['Offline'] })) };
}

const open = (userId: string, sync = syncMock()) =>
  realDb(userId, [{ provide: SyncService, useValue: sync }, { provide: TranslocoService, useValue: fakeTransloco() }]);

/** One of everything for `userId`, already synced, with ids that start with `prefix`. */
function seedPantry(db: DbService, userId: string, prefix = ''): void {
  const owned = { userId, createdAt: AT, updatedAt: AT, syncedAt: AT };
  const id = (name: string) => `${prefix}${name}`;
  insertRow(db, 'ingredient_categories', { id: id('cat-dairy'), name: 'Dairy', ...owned });
  insertRow(db, 'ingredients', { id: id('ing-milk'), name: 'Milk', categoryId: id('cat-dairy'), defaultShelfLifeDays: 7, energyKcal: 64.5, ...owned });
  insertRow(db, 'ingredients', { id: id('ing-rice'), name: 'Rice', categoryId: null, ...owned });
  insertRow(db, 'recipes', { id: id('rec-pudding'), name: 'Rice pudding', steps: '["Simmer."]', servings: 4, prepTime: 5, ...owned });
  insertRow(db, 'recipe_ingredients', { recipeId: id('rec-pudding'), ingredientId: id('ing-milk'), quantity: 1.5, unit: 'l', ...owned });
  insertRow(db, 'recipe_ingredients', { recipeId: id('rec-pudding'), ingredientId: id('ing-rice'), quantity: 200, unit: 'g', ...owned });
  insertRow(db, 'inventory', { id: id('inv-milk'), ingredientId: id('ing-milk'), quantity: 2, unit: 'l', minRestock: 1, expiry: '2026-02-01', barcode: '800123', ...owned });
  insertRow(db, 'meal_plans', { id: id('meal-1'), date: '2026-01-05', mealType: 'dinner', recipeId: id('rec-pudding'), servings: 2, completed: 1, ...owned });
  insertRow(db, 'nutrition_goals', { userId, dailyKcalGoal: 2000, trackFiber: 1, goalType: 'custom', updatedAt: AT });
  insertRow(db, 'nutrition_logs', { id: id('log-1'), userId, date: '2026-01-05', recipeId: id('rec-pudding'), servings: 1, totalKcal: 321.5, createdAt: AT });
}

describe('BackupService', () => {
  // jsdom has no crypto.subtle; every browser has it where the app can run at all (crypto.randomUUID needs the same).
  beforeAll(() => { Object.defineProperty(globalThis.crypto, 'subtle', { value: webcrypto.subtle, configurable: true }); });

  it('covers every column a user can fill in', () => {
    const setByTheRestore = ['userId', 'syncedAt', 'version', 'isDeleted', 'updatedAt'];
    for (const table of BACKUP_TABLES) {
      expect([...backupColumns(table)].sort(), table)
        .toEqual(DB_TABLE_COLUMNS[table].filter(column => !setByTheRestore.includes(column)).sort());
    }
  });

  describe('create', () => {
    const ids = (backup: ReturnType<BackupService['create']>, table: BackupTable) =>
      backup.tables[table].map(row => row['id'] ?? row['ingredientId']).sort();

    it('holds one of everything, without owner or sync columns', async () => {
      const db = await open(ME);
      seedPantry(db, ME);
      const backup = TestBed.inject(BackupService).create();

      expect(backup).toEqual(expect.objectContaining({ format: 'pantrypal-backup', version: 1 }));
      expect(JSON.stringify(backup)).not.toContain(ME);
      expect(Object.values(backup.tables).map(rows => rows.length)).toEqual([1, 2, 1, 2, 1, 1, 1, 1]);
      expect(backup.tables.inventory[0]).toEqual({
        id: 'inv-milk', ingredientId: 'ing-milk', quantity: 2, unit: 'l', minRestock: 1, expiry: '2026-02-01',
        location: null, barcode: '800123', createdAt: AT,
      });
    });

    it('leaves out deleted rows and the rows of housemates', async () => {
      const db = await open(ME);
      seedPantry(db, ME);
      seedPantry(db, 'partner', 'p-');
      db.setHouseholdMembers(['partner']);
      db.softDelete('inventory', 'inv-milk');
      expect(db.queryByUser('recipes')).toHaveLength(2); // the app shows both

      const backup = TestBed.inject(BackupService).create();

      expect(ids(backup, 'recipes')).toEqual(['rec-pudding']);
      expect(ids(backup, 'ingredients')).toEqual(['ing-milk', 'ing-rice']);
      expect(ids(backup, 'recipe_ingredients')).toEqual(['ing-milk', 'ing-rice']);
      expect(backup.tables.inventory).toEqual([]);
      expect(JSON.stringify(backup)).not.toContain('p-');
    });

    it('takes along a housemate\'s ingredient that one of the user\'s own items uses', async () => {
      const db = await open(ME);
      seedPantry(db, 'partner', 'p-');
      insertRow(db, 'inventory', { id: 'inv-mine', ingredientId: 'p-ing-rice', quantity: 1, unit: 'kg', minRestock: 0, userId: ME, createdAt: AT, updatedAt: AT });
      const backup = TestBed.inject(BackupService).create();

      expect(ids(backup, 'ingredients')).toEqual(['p-ing-rice']);
      expect(ids(backup, 'inventory')).toEqual(['inv-mine']);
      expect(backup.tables.recipes).toEqual([]);
    });
  });

  it('saves the backup as a dated JSON file', async () => {
    seedPantry(await open(ME), ME);
    const blobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => { blobs.push(blob); return 'blob:backup'; });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    let name = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { name = this.download; });

    TestBed.inject(BackupService).download();

    expect(name).toMatch(/^pantrypal-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(await blobs[0].text()).tables.recipes).toHaveLength(1);
    expect(document.querySelector('a[download]')).toBeNull();
    click.mockRestore();
    vi.unstubAllGlobals();
  });

  describe('restore', () => {
    const TABLES = ['ingredient_categories', 'ingredients', 'recipes', 'recipe_ingredients', 'inventory', 'meal_plans', 'nutrition_goals', 'nutrition_logs'];
    const SYNCED = TABLES.slice(0, 6);
    const dump = (db: DbService) => Object.fromEntries(TABLES.map(table => [table, db.query<any>(`SELECT * FROM ${table} ORDER BY 1, 2`)]));
    const asFile = (backup: unknown) => new Blob([JSON.stringify(backup)]);
    const restore = (backup: unknown) => TestBed.inject(BackupService).restore(asFile(backup));

    /** Every value in the backup but the ids, which a restore may change. */
    const contents = (backup: { tables: Record<string, object[]> }) => JSON.parse(
      JSON.stringify(backup.tables, (key, value) => (/^(id|\w+Id)$/.test(key) ? undefined : value))
    );

    /** A backup of a full pantry that belongs to `owner`. */
    async function backupOf(owner: string, change: (db: DbService) => void = () => undefined) {
      const db = await open(owner);
      seedPantry(db, owner);
      change(db);
      return TestBed.inject(BackupService).create();
    }

    it('gives an emptied account everything back, queued for sync', async () => {
      const backup = await backupOf(ME);
      const db = await open(ME);

      const result = await restore(backup);

      expect(result).toEqual({
        added: { ingredient_categories: 1, ingredients: 2, recipes: 1, recipe_ingredients: 2, inventory: 1, meal_plans: 1, nutrition_goals: 1, nutrition_logs: 1 },
        barcodesDropped: 0,
      });
      expect(contents(TestBed.inject(BackupService).create())).toEqual(contents(backup));
      expect(SYNCED.map(table => db.getChangedRecords(table).length)).toEqual([1, 2, 1, 2, 1, 1]);
    });

    it('adds nothing the second time, and leaves every row as it was', async () => {
      const backup = await backupOf(ME);
      const db = await open(ME);
      await restore(backup);
      const before = dump(db);
      expect(await restore(backup)).toEqual({ added: {}, barcodesDropped: 0 });
      expect(dump(db)).toEqual(before);
    });

    it('never changes what the user has now', async () => {
      const backup = await backupOf(ME);
      const db = await open(ME);
      seedPantry(db, ME);
      db.exec("UPDATE inventory SET quantity = 9, barcode = '999'");
      db.exec("UPDATE recipes SET name = 'Better pudding'");
      db.exec('UPDATE nutrition_goals SET dailyKcalGoal = 1800');
      // Took the rice out of a recipe the user still has: it stays out.
      db.exec("UPDATE recipe_ingredients SET isDeleted = 1 WHERE ingredientId = 'ing-rice'");
      const before = dump(db);

      expect((await restore(backup)).added).toEqual({});
      expect(dump(db)).toEqual(before);
    });

    it('brings back deleted rows as they were in the backup, a recipe with its ingredients', async () => {
      const backup = await backupOf(ME);
      const db = await open(ME);
      seedPantry(db, ME);
      db.softDelete('inventory', 'inv-milk');
      db.clearRecipeIngredients('rec-pudding', '2026-01-02T00:00:00.000Z');
      db.softDelete('recipes', 'rec-pudding');

      expect((await restore(backup)).added).toEqual({ recipes: 1, recipe_ingredients: 2, inventory: 1 });
      expect(TestBed.inject(BackupService).create().tables).toEqual(backup.tables);
      expect(db.getChangedRecords('recipes')).toHaveLength(1);
      expect(db.query('SELECT id FROM recipes')).toHaveLength(1);
    });

    it('syncs first, so a row the cloud has newer is not taken for missing', async () => {
      const backup = await backupOf(ME);
      const sync = syncMock();
      const db = await open(ME, sync);
      sync.syncNow.mockImplementationOnce(async () => {
        seedPantry(db, ME);
        db.exec('UPDATE inventory SET quantity = 7');
        return { success: true, errors: [] };
      });

      expect((await restore(backup)).added).toEqual({});
      expect(db.query('SELECT quantity FROM inventory')).toEqual([{ quantity: 7 }]);
    });

    it('waits for a running sync, then restores nothing when the cloud cannot be reached', async () => {
      const backup = await backupOf(ME);
      const sync = syncMock(false);
      sync.isSyncing.mockReturnValueOnce(true);
      const db = await open(ME, sync);
      const before = dump(db);

      await expect(restore(backup)).rejects.toThrow(RestoreNeedsSyncError);
      expect(sync.isSyncing).toHaveBeenCalledTimes(2);
      expect(dump(db)).toEqual(before);
    });

    describe('rows this device does not have', () => {
      it.each([['this account', ME], ['another account', OTHER]])('get new ids and keep their links, from a backup of %s', async (_, owner) => {
        const backup = await backupOf(owner);
        const db = await open(ME);
        await restore(backup);

        const rows = dump(db);
        const old = new Set(Object.values(backup.tables).flat().map(row => row['id']).filter(Boolean));
        for (const table of TABLES) {
          expect(rows[table].every((row: any) => row.userId === ME && !old.has(row.id)), table).toBe(true);
        }
        const nameOf = (id: string) => rows['ingredients'].find((i: any) => i.id === id)?.name;
        expect(nameOf(rows['inventory'][0].ingredientId)).toBe('Milk');
        expect(rows['recipe_ingredients'].map((r: any) => nameOf(r.ingredientId)).sort()).toEqual(['Milk', 'Rice']);
        expect(rows['recipe_ingredients'][0].recipeId).toBe(rows['recipes'][0].id);
        expect([rows['meal_plans'][0].recipeId, rows['nutrition_logs'][0].recipeId]).toEqual([rows['recipes'][0].id, rows['recipes'][0].id]);
        expect(rows['ingredients'].find((i: any) => i.name === 'Milk').categoryId).toBe(rows['ingredient_categories'][0].id);

        expect((await restore(backup)).added).toEqual({});
      });

      it('keeps the entry of a planned meal with that meal, so completing it again does not log it twice', async () => {
        const planned = (db: DbService) => db.exec("UPDATE nutrition_logs SET id = 'meal-meal-1'");
        const theirs = await backupOf(OTHER, planned);
        const db = await open(ME);
        await restore(theirs);
        const [meal] = db.query<any>('SELECT id FROM meal_plans');
        expect(meal.id).not.toBe('meal-1');
        expect(db.query('SELECT id FROM nutrition_logs')).toEqual([{ id: `meal-${meal.id}` }]);
        expect((await restore(theirs)).added).toEqual({});

        // A new device: the sync brought the meal, and only the log comes from the file.
        const mine = await backupOf(ME, planned);
        const fresh = await open(ME);
        seedPantry(fresh, ME);
        fresh.exec('DELETE FROM nutrition_logs');
        expect((await restore(mine)).added).toEqual({ nutrition_logs: 1 });
        expect(fresh.query('SELECT id FROM nutrition_logs')).toEqual([{ id: 'meal-meal-1' }]);
      });

      it('goes on using a housemate\'s rows it can see instead of copying them', async () => {
        const backup = await backupOf(OTHER);
        const db = await open(ME);
        seedPantry(db, OTHER);
        db.setHouseholdMembers([OTHER]);
        const before = dump(db);
        await restore({ ...backup, tables: { ...backup.tables, nutrition_goals: [], nutrition_logs: [] } });
        expect(dump(db)).toEqual(before);
      });

      it('does not touch the rows of an account that is not a housemate', async () => {
        const backup = await backupOf(OTHER);
        const db = await open(ME);
        seedPantry(db, OTHER);
        const theirs = () => TABLES.map(table => db.query(`SELECT * FROM ${table} WHERE userId = ?`, [OTHER]));
        const before = theirs();
        await restore(backup);
        expect(theirs()).toEqual(before);
        expect(db.query('SELECT id FROM recipes WHERE userId = ?', [ME])).toHaveLength(1);
      });
    });

    it('gives a housemate\'s ingredient an id of this account\'s own once the household is gone', async () => {
      const db = await open(ME);
      seedPantry(db, OTHER, 'p-');
      db.setHouseholdMembers([OTHER]);
      insertRow(db, 'inventory', { id: 'inv-mine', ingredientId: 'p-ing-rice', quantity: 1, unit: 'kg', minRestock: 0, userId: ME, createdAt: AT, updatedAt: AT });
      const backup = TestBed.inject(BackupService).create();
      db.setHouseholdMembers([]); // left the household: their rows leave this device, not the server
      expect(db.query('SELECT id FROM ingredients')).toEqual([]);
      db.softDelete('inventory', 'inv-mine');

      expect((await restore(backup)).added).toEqual({ ingredients: 1, inventory: 1 });

      // Under the old id, the server would refuse the whole ingredient push from now on.
      const [rice] = db.getChangedRecords<any>('ingredients');
      expect(rice).toEqual(expect.objectContaining({ name: 'Rice', userId: ME }));
      expect(rice.id).not.toBe('p-ing-rice');
      expect(db.query('SELECT id, ingredientId FROM inventory')).toEqual([{ id: 'inv-mine', ingredientId: rice.id }]);
    });

    it('never pushes the demo ingredient under its shared id', async () => {
      const backup = await backupOf(ME, db => {
        insertRow(db, 'ingredients', { id: 'ing-eggs', name: 'Eggs', userId: ME, updatedAt: AT });
        db.exec("UPDATE inventory SET ingredientId = 'ing-eggs'");
      });
      const db = await open(ME);
      await restore(backup);
      expect(db.query('SELECT ingredientId FROM inventory')).toEqual([{ ingredientId: `ing-eggs-${ME}` }]);
      expect(db.query("SELECT name FROM ingredients WHERE id LIKE 'ing-eggs%'")).toEqual([{ name: 'Eggs' }]);
      expect(db.query("SELECT id FROM ingredients WHERE id = 'ing-eggs'")).toEqual([]);
    });

    it('gives sample data back as the samples of the account that restores it', async () => {
      const samples = async (userId: string) => {
        const db = await open(userId);
        TestBed.inject(SampleDataService).add();
        return db;
      };
      const ids = (db: DbService) =>
        ['ingredients', 'inventory', 'recipes', 'meal_plans'].flatMap(t => db.query<{ id: string }>(`SELECT id FROM ${t} ORDER BY id`)).map(r => r.id);
      const theirs = ids(await samples(OTHER));
      await samples(ME);
      const backup = TestBed.inject(BackupService).create();
      expect(JSON.stringify(backup)).not.toContain(ME);

      // The same account still has them: nothing to add.
      expect((await restore(backup)).added).toEqual({});

      const db = await open(OTHER);
      expect((await restore(backup)).added).toEqual({ ingredients: 7, inventory: 7, recipes: 2, recipe_ingredients: 7, meal_plans: 2 });
      expect(ids(db)).toEqual(theirs);
      TestBed.inject(SampleDataService).remove();
      expect(db.queryByUser('ingredients')).toEqual([]);
    });

    it('drops a barcode that another item has now, and says how many', async () => {
      const backup = await backupOf(ME, db =>
        insertRow(db, 'inventory', { id: 'inv-rice', ingredientId: 'ing-rice', quantity: 1, unit: 'kg', minRestock: 0, barcode: '555', userId: ME, createdAt: AT, updatedAt: AT }));
      const db = await open(ME);
      insertRow(db, 'inventory', { id: 'inv-new', ingredientId: 'oat-milk', quantity: 1, unit: 'l', minRestock: 0, barcode: '800123', userId: ME, createdAt: AT, updatedAt: AT });

      const result = await restore(backup);

      expect(result.barcodesDropped).toBe(1);
      expect(db.query('SELECT quantity, unit, barcode FROM inventory ORDER BY quantity, unit')).toEqual([
        { quantity: 1, unit: 'kg', barcode: '555' }, { quantity: 1, unit: 'l', barcode: '800123' }, { quantity: 2, unit: 'l', barcode: null },
      ]);
    });

    it('writes nothing from a damaged file, or when a write fails half-way', async () => {
      const backup = await backupOf(ME);
      const sync = syncMock();
      const db = await open(ME, sync);
      const before = dump(db);

      const damaged = structuredClone(backup);
      damaged.tables.meal_plans[0]['servings'] = 'two';
      await expect(restore(damaged)).rejects.toThrow('meal_plans[0].servings');
      expect(sync.syncNow).not.toHaveBeenCalled();

      const exec = db.exec.bind(db);
      vi.spyOn(db, 'exec').mockImplementation((sql, params) => {
        if (sql.includes('INTO meal_plans')) throw new Error('disk full');
        return exec(sql, params);
      });
      await expect(restore(backup)).rejects.toThrow('disk full');
      expect(dump(db)).toEqual(before);
    });

    it('refuses a file over the size limit without reading it', async () => {
      await open(ME);
      const text = vi.fn();
      await expect(TestBed.inject(BackupService).restore({ size: 21 * 1024 * 1024, text } as unknown as Blob)).rejects.toThrow('bytes');
      expect(text).not.toHaveBeenCalled();
    });

    it('reloads open screens and starts a sync, but only when something was added', async () => {
      const backup = await backupOf(ME);
      const sync = syncMock();
      await open(ME, sync);
      const tables: string[] = [];
      TestBed.inject(DataEventsService).on('recipes', 'inventory', 'nutrition_goals').subscribe(event => tables.push(event.table));

      await restore(backup);
      expect(tables).toEqual(['recipes', 'inventory', 'nutrition_goals']);
      expect(sync.syncNow).toHaveBeenCalledTimes(2);

      await restore(backup);
      expect(tables).toHaveLength(3);
      expect(sync.syncNow).toHaveBeenCalledTimes(3);
    });
  });
});

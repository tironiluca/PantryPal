import { TestBed } from '@angular/core/testing';
import { insertRow, realDb } from '../../../testing/real-db';
import { BACKUP_TABLES, BackupTable, backupColumns } from '../utils/backup-format';
import { BackupService } from './backup.service';
import { DB_TABLE_COLUMNS, DbService } from './db.service';

const ME = '11111111-1111-4111-8111-111111111111';
const AT = '2026-01-01T00:00:00.000Z';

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
      const db = await realDb(ME);
      seedPantry(db, ME);
      const backup = TestBed.inject(BackupService).create();

      expect(backup).toEqual(expect.objectContaining({ format: 'pantrypal-backup', version: 1, owner: ME }));
      expect(Object.values(backup.tables).map(rows => rows.length)).toEqual([1, 2, 1, 2, 1, 1, 1, 1]);
      expect(backup.tables.inventory[0]).toEqual({
        id: 'inv-milk', ingredientId: 'ing-milk', quantity: 2, unit: 'l', minRestock: 1, expiry: '2026-02-01',
        location: null, barcode: '800123', createdAt: AT,
      });
    });

    it('leaves out deleted rows and the rows of housemates', async () => {
      const db = await realDb(ME);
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
      const db = await realDb(ME);
      seedPantry(db, 'partner', 'p-');
      insertRow(db, 'inventory', { id: 'inv-mine', ingredientId: 'p-ing-rice', quantity: 1, unit: 'kg', minRestock: 0, userId: ME, createdAt: AT, updatedAt: AT });
      const backup = TestBed.inject(BackupService).create();

      expect(ids(backup, 'ingredients')).toEqual(['p-ing-rice']);
      expect(ids(backup, 'inventory')).toEqual(['inv-mine']);
      expect(backup.tables.recipes).toEqual([]);
    });
  });

  it('saves the backup as a dated JSON file', async () => {
    seedPantry(await realDb(ME), ME);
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
});

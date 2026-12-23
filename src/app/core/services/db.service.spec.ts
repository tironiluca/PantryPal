import { TranslocoService } from '@jsverse/transloco';
import { translocoTesting } from '../../../testing/transloco-testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import initSqlJs from 'sql.js/dist/sql-wasm.js';
import { AuthService } from './auth.service';
import { DATABASE_UNAVAILABLE_MESSAGE, DB_TABLE_COLUMNS, DbService } from './db.service';
import { SnackbarService } from './snackbar.service';
import { DataEventsService } from './data-events.service';

const storage = vi.hoisted(() => new Map<string, Uint8Array>());
const openDbMock = vi.hoisted(() => vi.fn(async () => ({
  get: vi.fn(async (_store: string, key: string) => storage.get(key)),
  put: vi.fn(async (_store: string, value: Uint8Array, key: string) => {
    storage.set(key, value);
  }),
  close: vi.fn(),
})));

vi.mock('idb', () => ({ openDB: openDbMock }));

describe('DbService SQL identifier validation', () => {
  let service: DbService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        DbService,
        {
          provide: AuthService,
          useValue: { getCurrentUserId: () => null },
        },
      ],
    });
    service = TestBed.inject(DbService);
  });

  it('rejects an unknown table before building a user query', () => {
    expect(() => service.queryByUser('inventory; DROP TABLE users')).toThrow(/Invalid database table/);
  });

  it('rejects unknown or duplicate bulk-insert columns', () => {
    expect(() => service.bulkInsert('inventory', [], ['name; DROP TABLE users'])).toThrow(/Invalid database column/);
    expect(() => service.bulkInsert('inventory', [], ['barcode', 'barcode'])).toThrow(/Invalid database columns/);
  });

  it('rejects an unsafe bulk-update identifier', () => {
    expect(() => service.bulkUpdate('inventory', [], ['quantity'], 'id OR 1=1')).toThrow(/Invalid database column/);
  });

  it('keeps the shared allowlist limited to known schema tables', () => {
    expect(DB_TABLE_COLUMNS.inventory).toContain('barcode');
    expect(DB_TABLE_COLUMNS['users']).toBeUndefined();
  });

  it('loads an ingredient name and its inventory through one service method', () => {
    const queryByUser = vi.spyOn(service, 'queryByUser')
      .mockReturnValueOnce([{ name: 'Milk' }])
      .mockReturnValueOnce([{ quantity: 2, unit: 'l', expiry: '2026-09-01' }]);

    expect(service.getIngredientInventory('ingredient-1')).toEqual({
      name: 'Milk',
      inventory: [{ quantity: 2, unit: 'l', expiry: '2026-09-01' }],
    });
    expect(queryByUser).toHaveBeenNthCalledWith(1, 'ingredients', 'id = ?', ['ingredient-1']);
    expect(queryByUser).toHaveBeenNthCalledWith(2, 'inventory', 'ingredientId = ?', ['ingredient-1']);
  });

  it('loads recipe ingredients and names through user-scoped queries', () => {
    const queryByUser = vi.spyOn(service, 'queryByUser')
      .mockReturnValueOnce([{ id: 'ingredient-1', name: 'Milk' }])
      .mockReturnValueOnce([{ ingredientId: 'ingredient-1', quantity: 2, unit: 'l' }]);

    expect(service.getRecipeIngredients('recipe-1')).toEqual([
      { ingredientId: 'ingredient-1', quantity: 2, unit: 'l', name: 'Milk' },
    ]);
    expect(queryByUser).toHaveBeenNthCalledWith(1, 'ingredients');
    expect(queryByUser).toHaveBeenNthCalledWith(2, 'recipe_ingredients', 'recipeId = ?', ['recipe-1']);
  });

  it('loads only positive inventory through a user-scoped query', () => {
    const queryByUser = vi.spyOn(service, 'queryByUser').mockReturnValue([
      { id: 'inventory-1', quantity: 2, unit: 'l' },
    ]);

    expect(service.getInventoryForIngredient('ingredient-1')).toEqual([
      { id: 'inventory-1', quantity: 2, unit: 'l' },
    ]);
    expect(queryByUser).toHaveBeenCalledWith(
      'inventory',
      'ingredientId = ? AND quantity > 0',
      ['ingredient-1']
    );
  });

  it('loads selected ingredient names through a user-scoped query', () => {
    const queryByUser = vi.spyOn(service, 'queryByUser').mockReturnValue([
      { id: 'ingredient-1', name: 'Milk' },
    ]);

    expect(service.getIngredientsByIds(['ingredient-1', 'ingredient-2'])).toEqual([
      { id: 'ingredient-1', name: 'Milk' },
    ]);
    expect(queryByUser).toHaveBeenCalledWith(
      'ingredients',
      'id IN (?,?)',
      ['ingredient-1', 'ingredient-2']
    );
  });

  it('does not query when no ingredient names are requested', () => {
    const queryByUser = vi.spyOn(service, 'queryByUser');

    expect(service.getIngredientsByIds([])).toEqual([]);
    expect(queryByUser).not.toHaveBeenCalled();
  });

  it('loads categories and available ingredients in display order', () => {
    vi.spyOn(service, 'queryByUser')
      .mockReturnValueOnce([
        { id: 'cat-2', name: 'Vegetables' },
        { id: 'cat-1', name: 'Dairy' },
      ])
      .mockReturnValueOnce([
        { id: 'ing-2', name: 'Zucchini', categoryId: 'cat-2' },
        { id: 'ing-1', name: 'Milk', categoryId: 'cat-1' },
        { id: 'ing-3', name: 'Salt' },
      ]);

    // No category name is made up here: the view decides how to show a missing one.
    expect(service.getAvailableIngredients()).toEqual([
      { id: 'ing-1', name: 'Milk', categoryId: 'cat-1', category: 'Dairy' },
      { id: 'ing-3', name: 'Salt', categoryId: null, category: null },
      { id: 'ing-2', name: 'Zucchini', categoryId: 'cat-2', category: 'Vegetables' },
    ]);
  });

  it('loads a user-scoped recipe and counts active recipe ingredients', () => {
    vi.spyOn(service, 'queryByUser').mockReturnValue([
      { id: 'recipe-1', name: 'Soup', imageUrl: '', servings: 2 },
    ]);
    vi.spyOn(service, 'getRecipeIngredients').mockReturnValue([
      { ingredientId: 'ing-1', quantity: 1, unit: 'pcs', name: 'Carrot' },
    ]);

    expect(service.getRecipesWithIngredientCounts()).toEqual([
      { id: 'recipe-1', name: 'Soup', imageUrl: '', servings: 2, ingredientCount: 1 },
    ]);
  });

  it('loads a recipe through the user-scoped contract', () => {
    const queryByUser = vi.spyOn(service, 'queryByUser').mockReturnValue([
      { id: 'recipe-1', name: 'Soup' },
    ]);

    expect(service.getRecipe('recipe-1')).toEqual({ id: 'recipe-1', name: 'Soup' });
    expect(queryByUser).toHaveBeenCalledWith('recipes', 'id = ?', ['recipe-1']);
  });
});

describe('DbService typed mutation methods', () => {
  let service: DbService;
  let exec: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        DbService,
        { provide: AuthService, useValue: { getCurrentUserId: () => null } },
      ],
    });
    service = TestBed.inject(DbService);
    exec = vi.spyOn(service, 'exec').mockImplementation(() => undefined as any);
  });

  it('creates an inventory item with every column in order', () => {
    service.createInventoryItem({
      id: 'inv-1', ingredientId: 'ing-1', quantity: 2, unit: 'kg', minRestock: 1,
      expiry: '2026-05-01', location: 'fridge', barcode: '123', createdAt: 't1', updatedAt: 't1',
    });

    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO inventory'),
      ['inv-1', 'ing-1', 2, 'kg', 1, '2026-05-01', 'fridge', '123', null, 1, 0, 't1', 't1']
    );
  });

  it('updates an inventory item\'s details', () => {
    service.updateInventoryItemDetails('inv-1', {
      ingredientId: 'ing-1', quantity: 3, unit: 'kg', minRestock: 1,
      expiry: null, location: null, barcode: null, updatedAt: 't2',
    });

    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE inventory SET'),
      ['ing-1', 3, 'kg', 1, null, null, null, 't2', 'inv-1']
    );
  });

  it('sets an inventory item quantity directly', () => {
    service.setInventoryQuantity('inv-1', 0, 't3');

    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE inventory SET quantity = ?'),
      [0, 't3', 'inv-1']
    );
  });

  it('creates an ingredient', () => {
    service.createIngredient({ id: 'ing-1', name: 'Flour', categoryId: 'cat-1', defaultShelfLifeDays: 30, notifyStartDays: 3, notifyRepeatDays: 1 });

    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO ingredients'),
      ['ing-1', 'Flour', 'cat-1', 30, 3, 1, null, 1, 0, expect.any(String), expect.any(String)]
    );
  });

  it('updates an ingredient\'s details', () => {
    service.updateIngredientDetails('ing-1', { name: 'Flour', categoryId: null, defaultShelfLifeDays: null, notifyStartDays: null, notifyRepeatDays: null });

    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE ingredients SET'),
      ['Flour', null, null, null, null, expect.any(String), 'ing-1']
    );
  });

  it('creates a recipe with a fresh version and not deleted', () => {
    service.createRecipe({
      id: 'rec-1', name: 'Soup', steps: '[]', servings: 2, prepTime: 5, cookTime: 10,
      imageUrl: null, notes: null, userId: 'u1', createdAt: 't1', updatedAt: 't1',
    });

    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO recipes'),
      ['rec-1', 'Soup', '[]', 2, 5, 10, null, null, 'u1', 1, 0, 't1', 't1']
    );
  });

  it('creates an imported recipe with source attribution', () => {
    service.createImportedRecipe({
      id: 'rec-1', name: 'Soup', steps: 'Mix', userId: 'u1', sourceUrl: 'https://example.com',
      sourceName: 'Example', importedAt: 't1', imageUrl: null, prepTime: null, cookTime: null,
      servings: null, createdAt: 't1', updatedAt: 't1',
    });

    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO recipes'),
      ['rec-1', 'Soup', 'Mix', 'u1', 'https://example.com', 'Example', 't1', null, null, null, null, 1, 0, 't1', 't1']
    );
  });

  it('updates a recipe\'s details and bumps its version', () => {
    service.updateRecipeDetails('rec-1', {
      name: 'Soup v2', steps: '[]', servings: 3, prepTime: null, cookTime: null,
      imageUrl: null, notes: null, updatedAt: 't2',
    });

    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE recipes'),
      ['Soup v2', '[]', 3, null, null, null, null, 't2', 'rec-1']
    );
  });

  it('soft-deletes a recipe\'s ingredients', () => {
    service.clearRecipeIngredients('rec-1', 't2');

    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE recipe_ingredients SET isDeleted = 1'),
      ['t2', 'rec-1']
    );
  });

  it('hard-deletes a recipe\'s ingredients', () => {
    service.deleteRecipeIngredientsByRecipe('rec-1');

    expect(exec).toHaveBeenCalledWith('DELETE FROM recipe_ingredients WHERE recipeId = ?', ['rec-1']);
  });

  it('adds a recipe ingredient row', () => {
    service.addRecipeIngredient({ recipeId: 'rec-1', ingredientId: 'ing-1', quantity: 2, unit: 'cup', userId: 'u1', createdAt: 't1', updatedAt: 't1' });

    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO recipe_ingredients'),
      ['rec-1', 'ing-1', 2, 'cup', 'u1', 1, 0, 't1', 't1']
    );
  });
});

describe('DbService persistence fallback', () => {
  let service: DbService;
  let snackbar: { warning: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    storage.clear();
    openDbMock.mockClear();
    snackbar = { warning: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        DbService,
        {
          provide: AuthService,
          useValue: { getCurrentUserId: () => null },
        },
        { provide: SnackbarService, useValue: snackbar },
      ],
      imports: [translocoTesting()],
    });
    service = TestBed.inject(DbService);
  });

  it('reads and writes the database through IndexedDB when OPFS is unavailable', async () => {
    const db = service as any;
    db.db = { export: () => new Uint8Array([1, 2, 3]) };

    await db.writeToOPFS('pantrypal.db', new Uint8Array([4, 5]));
    expect(storage.get('pantrypal.db')).toEqual(new Uint8Array([4, 5]));

    await expect(db.readFromOPFS('pantrypal.db')).resolves.toEqual(new Uint8Array([4, 5]));
    expect(service.persistenceAvailable()).toBe(true);
  });

  it('keeps the in-memory database readable after persistence fails', async () => {
    openDbMock.mockRejectedValue(new Error('IndexedDB unavailable'));
    const SQL = await initSqlJs({ locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}` });
    const db = service as any;
    db.db = new SQL.Database();
    db.db.run('CREATE TABLE inventory (id TEXT PRIMARY KEY, quantity REAL)');

    await service.exec('INSERT INTO inventory (id, quantity) VALUES (?, ?)', ['i1', 1]);
    await service.exec('UPDATE inventory SET quantity = ? WHERE id = ?', [5, 'i1']);

    expect(service.persistenceAvailable()).toBe(false);
    expect(service.databaseAvailable()).toBe(true);
    expect(service.query('SELECT id, quantity FROM inventory')).toEqual([{ id: 'i1', quantity: 5 }]);
  });

  it('reports the database unavailable and rejects writes when the engine cannot start', async () => {
    const db = service as any;
    db.db = null;
    db.databaseAvailableSignal.set(false);

    expect(service.databaseAvailable()).toBe(false);
    expect(service.query('SELECT * FROM inventory')).toEqual([]);
    expect(() => service.exec('INSERT INTO inventory (id) VALUES (?)', ['i1'])).toThrow(DATABASE_UNAVAILABLE_MESSAGE);
    await expect(service.execBatch([{ sql: 'SELECT 1', params: [] }])).rejects.toThrow(DATABASE_UNAVAILABLE_MESSAGE);
    await expect(service.persist()).resolves.toBeUndefined();
  });

  it('marks persistence unavailable and warns once when both backends fail', async () => {
    openDbMock.mockRejectedValue(new Error('IndexedDB unavailable'));
    const db = service as any;
    db.db = { export: () => new Uint8Array([1, 2, 3]) };

    await service.persist();
    await service.persist();

    expect(service.persistenceAvailable()).toBe(false);
    expect(snackbar.warning).toHaveBeenCalledTimes(1);
    expect(snackbar.warning).toHaveBeenCalledWith(
      "This device can't save your changes right now. They will be lost when you close PantryPal.",
    );
  });

  it('warns in the active language', async () => {
    openDbMock.mockRejectedValue(new Error('IndexedDB unavailable'));
    TestBed.inject(TranslocoService).setActiveLang('it');
    (service as any).db = { export: () => new Uint8Array([1, 2, 3]) };

    await service.persist();

    expect(snackbar.warning).toHaveBeenCalledWith(
      'Al momento questo dispositivo non riesce a salvare le modifiche. Andranno perse alla chiusura di PantryPal.',
    );
  });
});

describe('DbService barcode migration', () => {
  let service: DbService;
  let SQL: any;
  let currentUserId: string | null;

  beforeAll(async () => {
    SQL = await initSqlJs({
      locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}`,
    });
  });

  beforeEach(() => {
    currentUserId = null;
    TestBed.configureTestingModule({
      providers: [
        DbService,
        { provide: AuthService, useValue: { getCurrentUserId: () => currentUserId } },
      ],
    });
    service = TestBed.inject(DbService);
    const db = new SQL.Database();
    db.run(`
      CREATE TABLE inventory (
        id TEXT PRIMARY KEY, barcode TEXT, userId TEXT, isDeleted INTEGER DEFAULT 0
      );
      INSERT INTO inventory (id, barcode, userId, isDeleted) VALUES
        ('guest-first', '111', NULL, 0),
        ('guest-duplicate', '111', NULL, 0),
        ('user-first', '111', 'user-1', 0),
        ('other-user', '111', 'user-2', 0),
        ('deleted', '222', NULL, 1),
        ('empty', '', NULL, 0);
    `);
    (service as any).db = db;
  });

  it('preserves the first barcode per user or guest scope', () => {
    (service as any).migrateInventoryBarcodeIndex();

    const rows = (service as any).query<any>('SELECT id, barcode FROM inventory ORDER BY id');
    expect(rows).toEqual([
      { id: 'deleted', barcode: '222' },
      { id: 'empty', barcode: '' },
      { id: 'guest-duplicate', barcode: null },
      { id: 'guest-first', barcode: '111' },
      { id: 'other-user', barcode: '111' },
      { id: 'user-first', barcode: '111' },
    ]);
  });

  it('enforces uniqueness for active rows while allowing isolated scopes', () => {
    (service as any).migrateInventoryBarcodeIndex();

    expect(() => (service as any).db.run(
      "INSERT INTO inventory (id, barcode, userId) VALUES ('same-guest', '111', NULL)"
    )).toThrow();
    expect(() => (service as any).db.run(
      "INSERT INTO inventory (id, barcode, userId) VALUES ('same-user', '111', 'user-1')"
    )).toThrow();
    expect(() => (service as any).db.run(
      "INSERT INTO inventory (id, barcode, userId) VALUES ('new-user', '111', 'user-3')"
    )).not.toThrow();
    expect(() => (service as any).db.run(
      "INSERT INTO inventory (id, barcode, userId, isDeleted) VALUES ('deleted-copy', '222', NULL, 1)"
    )).not.toThrow();
  });

  it('returns only guest or current-user inventory rows', () => {
    (service as any).migrateInventoryBarcodeIndex();

    expect((service as any).queryByUser('inventory').map((row: any) => row.id)).toEqual([
      'guest-first', 'guest-duplicate', 'empty',
    ]);

    currentUserId = 'user-1';
    expect((service as any).queryByUser('inventory').map((row: any) => row.id)).toEqual(['user-first']);
  });
});
describe('DbService sync bookkeeping (real SQLite schema)', () => {
  let service: DbService;
  let SQL: any;
  let currentUserId: string | null;

  beforeAll(async () => {
    SQL = await initSqlJs({
      locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}`,
    });
  });

  beforeEach(() => {
    currentUserId = 'user-1';
    TestBed.configureTestingModule({
      providers: [
        DbService,
        { provide: AuthService, useValue: { getCurrentUserId: () => currentUserId } },
      ],
    });
    service = TestBed.inject(DbService);
    (service as any).db = new SQL.Database();
    (service as any).migrate();
    vi.spyOn(service, 'persist').mockResolvedValue(undefined);
  });

  const insertIngredient = (id: string, updatedAt: string | null, syncedAt: string | null, userId = 'user-1') =>
    service.exec(
      'INSERT INTO ingredients (id, name, userId, updatedAt, syncedAt) VALUES (?, ?, ?, ?, ?)',
      [id, id, userId, updatedAt, syncedAt]
    );

  it('returns only rows never synced or edited after their own last sync', () => {
    insertIngredient('never-synced', '2026-01-01T00:00:00.000Z', null);
    insertIngredient('edited', '2026-01-03T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
    insertIngredient('clean', '2026-01-02T00:00:00.000Z', '2026-01-03T00:00:00.000Z');
    insertIngredient('other-user', null, null, 'user-2');

    const ids = service.getChangedRecords<any>('ingredients').map(r => r.id).sort();

    expect(ids).toEqual(['edited', 'never-synced']);
  });

  it('counts a recipe as waiting while one of its ingredient lines is, but only once', () => {
    const synced = '2026-01-03T00:00:00.000Z';
    service.exec("INSERT INTO recipes (id, name, userId, updatedAt, syncedAt) VALUES ('soup', 'Soup', 'user-1', ?, ?)", [synced, synced]);
    const line = (ingredientId: string, syncedAt: string | null) => service.exec(
      "INSERT INTO recipe_ingredients (recipeId, ingredientId, quantity, unit, userId, updatedAt, syncedAt) VALUES ('soup', ?, 1, 'g', 'user-1', ?, ?)",
      [ingredientId, synced, syncedAt]
    );
    service.exec('DELETE FROM ingredients');

    line('leek', synced);
    expect(service.getSyncStats().unsyncedCount).toBe(0);

    line('carrot', null);
    line('potato', null);
    expect(service.getSyncStats().tables['recipes'].unsynced).toBe(1);
    expect(service.getSyncStats().unsyncedCount).toBe(1);
  });

  it('remembers the last complete sync per user, without taking it for a pull cursor', () => {
    expect(service.getLastCompleteSync('user-1')).toBeNull();

    service.setLastCompleteSync('user-1', '2026-01-01T00:00:00.000Z');
    service.setLastCompleteSync('user-1', '2026-01-02T00:00:00.000Z');

    expect(service.getLastCompleteSync('user-1')).toBe('2026-01-02T00:00:00.000Z');
    expect(service.getLastCompleteSync('user-2')).toBeNull();
    // A device upgrading from the old single cursor would otherwise pull every deleted row back.
    expect(service.hasSyncCursors('user-1')).toBe(false);
  });

  it('marks pushed rows synced unless they were edited again during the push', async () => {
    insertIngredient('a', '2026-01-01T00:00:00.000Z', null);
    insertIngredient('b', '2026-01-01T00:00:00.000Z', null);
    const pushed = service.getChangedRecords<any>('ingredients');

    // Row b is edited while the upsert is in flight.
    service.exec('UPDATE ingredients SET name = ?, updatedAt = ? WHERE id = ?', ['b2', '2026-01-01T00:00:05.000Z', 'b']);
    await service.markRowsSynced('ingredients', pushed, '2026-01-01T00:00:10.000Z');

    expect(service.getChangedRecords<any>('ingredients').map(r => r.id)).toEqual(['b']);
  });

  it('marks recipe ingredients synced by their composite key', async () => {
    service.exec(
      'INSERT INTO recipe_ingredients (recipeId, ingredientId, quantity, unit, userId, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
      ['r1', 'i1', 1, 'g', 'user-1', '2026-01-01T00:00:00.000Z']
    );
    const pushed = service.getChangedRecords<any>('recipe_ingredients');

    await service.markRowsSynced('recipe_ingredients', pushed, '2026-01-02T00:00:00.000Z');

    expect(service.getChangedRecords<any>('recipe_ingredients')).toEqual([]);
  });

  it('stores pull cursors per user and table, and overwrites them', () => {
    expect(service.getSyncCursor('user-1', 'inventory')).toBeNull();

    service.setSyncCursor('user-1', 'inventory', '2026-01-01T00:00:00Z');
    service.setSyncCursor('user-1', 'inventory', '2026-02-01T00:00:00Z');
    service.setSyncCursor('user-2', 'inventory', '2026-03-01T00:00:00Z');

    expect(service.getSyncCursor('user-1', 'inventory')).toBe('2026-02-01T00:00:00Z');
    expect(service.getSyncCursor('user-1', 'recipes')).toBeNull();
    expect(service.getSyncCursor('user-2', 'inventory')).toBe('2026-03-01T00:00:00Z');
  });

  it('keeps the cursor out of the synced tables', () => {
    for (const table of ['ingredient_categories', 'ingredients', 'inventory', 'recipes', 'recipe_ingredients', 'meal_plans']) {
      expect(DB_TABLE_COLUMNS[table]).not.toContain('pullCursor');
    }
    expect(() => service.getSyncCursor('user-1', 'sync_state')).toThrow();
  });

  it('prunes sync log entries older than the cutoff', () => {
    service.logSync('inventory', 'push', 'old', true);
    service.exec('UPDATE sync_log SET timestamp = ? WHERE recordId = ?', ['2020-01-01T00:00:00.000Z', 'old']);
    service.logSync('inventory', 'push', 'new', true);

    service.pruneSyncLog('2025-01-01T00:00:00.000Z');

    const ids = (service as any).query('SELECT recordId FROM sync_log').map((r: any) => r.recordId);
    expect(ids).toEqual(['new']);
  });

  it('soft-deleted rows become dirty so the deletion is pushed', async () => {
    insertIngredient('gone', '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
    expect(service.getChangedRecords<any>('ingredients')).toEqual([]);

    service.softDelete('ingredients', 'gone');

    const [row] = service.getChangedRecords<any>('ingredients');
    expect(row).toMatchObject({ id: 'gone', isDeleted: 1 });
  });

  it('records the edit time when ingredient details change', () => {
    insertIngredient('i1', '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z');

    service.updateIngredientDetails('i1', {
      name: 'Renamed', categoryId: null, defaultShelfLifeDays: null, notifyStartDays: null, notifyRepeatDays: null,
    });

    expect(service.getChangedRecords<any>('ingredients').map(r => r.name)).toEqual(['Renamed']);
  });
});

describe('DbService local account cleanup (real SQLite schema)', () => {
  let service: DbService;

  beforeEach(async () => {
    const SQL = await initSqlJs({ locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}` });
    TestBed.configureTestingModule({
      providers: [DbService, { provide: AuthService, useValue: { getCurrentUserId: () => 'user-1' } }],
    });
    service = TestBed.inject(DbService);
    (service as any).db = new SQL.Database();
    (service as any).migrate();
    vi.spyOn(service, 'persist').mockResolvedValue(undefined);
  });

  it('removes only the deleted user\'s rows, including sync cursors', async () => {
    for (const user of ['user-1', 'user-2']) {
      service.exec('INSERT INTO ingredients (id, name, userId) VALUES (?, ?, ?)', [`ing-${user}`, 'Flour', user]);
      service.exec('INSERT INTO inventory (id, ingredientId, quantity, unit, minRestock, userId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [`inv-${user}`, `ing-${user}`, 1, 'g', 0, user, '2026-01-01', '2026-01-01']);
      service.setSyncCursor(user, 'inventory', '2026-01-01T00:00:00Z');
    }

    service.deleteLocalUserData('user-1');
    await Promise.resolve();

    const q = (sql: string) => (service as any).query(sql).map((r: any) => r.userId);
    expect(q('SELECT userId FROM ingredients')).toEqual(['user-2']);
    expect(q('SELECT userId FROM inventory')).toEqual(['user-2']);
    expect(q('SELECT userId FROM sync_state')).toEqual(['user-2']);
  });
});

describe('DbService rows created while signed in (real SQLite schema)', () => {
  let service: DbService;

  beforeEach(async () => {
    const SQL = await initSqlJs({ locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}` });
    TestBed.configureTestingModule({
      providers: [DbService, { provide: AuthService, useValue: { getCurrentUserId: () => 'user-1' } }],
    });
    service = TestBed.inject(DbService);
    (service as any).db = new SQL.Database();
    (service as any).migrate();
    vi.spyOn(service, 'persist').mockResolvedValue(undefined);
  });

  it('lists and queues for sync an inventory item created in the dialog', () => {
    service.createInventoryItem({
      id: 'inv-1', ingredientId: 'ing-1', quantity: 2, unit: 'kg', minRestock: 1,
      expiry: null, location: null, barcode: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(service.queryByUser<any>('inventory').map(r => r.id)).toEqual(['inv-1']);
    expect(service.getChangedRecords<any>('inventory').map(r => r.id)).toEqual(['inv-1']);
  });

  it('lists and queues for sync an ingredient created in the dialog', () => {
    service.createIngredient({ id: 'ing-9', name: 'Flour', categoryId: null, defaultShelfLifeDays: null, notifyStartDays: null, notifyRepeatDays: null });

    expect(service.queryByUser<any>('ingredients').map(r => r.id)).toEqual(['ing-9']);
    expect(service.getChangedRecords<any>('ingredients').map(r => r.id)).toEqual(['ing-9']);
  });
});

describe('DbService demo ingredient (real SQLite schema)', () => {
  let service: DbService;
  const ids = (sql: string) => service.query<any>(sql).map(r => Object.values(r).join(' '));

  beforeEach(async () => {
    const SQL = await initSqlJs({ locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}` });
    TestBed.configureTestingModule({
      providers: [DbService, { provide: AuthService, useValue: { getCurrentUserId: () => 'user-1' } }],
    });
    service = TestBed.inject(DbService);
    (service as any).db = new SQL.Database();
    (service as any).migrate();
    vi.spyOn(service, 'persist').mockResolvedValue(undefined);
    service.exec("INSERT INTO ingredients (id, name, categoryId) VALUES ('ing-eggs', 'Eggs', 'cat-fridge')");
    service.migrateLocalDataToUser('user-1');
  });

  it('is pushed under an id of the account\'s own, the same on each of its devices', () => {
    service.claimDemoIngredient('user-1');
    service.claimDemoIngredient('user-1');
    expect(service.getChangedRecords<any>('ingredients').map(r => r.id)).toEqual(['ing-eggs-user-1']);
  });

  it('keeps the inventory and recipes that use it, and corrects what was already pushed', () => {
    const at = '2026-01-01T00:00:00.000Z';
    service.exec("INSERT INTO inventory (id, ingredientId, quantity, unit, minRestock, userId, createdAt, updatedAt, syncedAt) VALUES ('inv-1', 'ing-eggs', 6, 'pcs', 1, 'user-1', ?, ?, ?)", [at, at, at]);
    for (const recipeId of ['new', 'pushed']) {
      service.addRecipeIngredient({ recipeId, ingredientId: 'ing-eggs', quantity: 2, unit: 'pcs', userId: 'user-1', createdAt: at, updatedAt: at });
    }
    service.exec("UPDATE recipe_ingredients SET syncedAt = ? WHERE recipeId = 'pushed'", [at]);

    service.claimDemoIngredient('user-1');

    expect(ids('SELECT ingredientId FROM inventory')).toEqual(['ing-eggs-user-1']);
    expect(service.getChangedRecords<any>('inventory')).toHaveLength(1);
    expect(ids('SELECT recipeId, ingredientId, quantity, isDeleted FROM recipe_ingredients ORDER BY recipeId, ingredientId')).toEqual([
      'new ing-eggs-user-1 2 0',
      'pushed ing-eggs 2 1',
      'pushed ing-eggs-user-1 2 0',
    ]);
    expect(service.getChangedRecords('recipe_ingredients')).toHaveLength(3);
  });

  it('reads the ingredients again from the start, for a housemate\'s row the old id had blocked', () => {
    service.setSyncCursor('user-1', 'ingredients', '2026-01-01T00:00:00.000Z');
    service.setSyncCursor('user-1', 'inventory', '2026-01-01T00:00:00.000Z');
    expect(service.claimDemoIngredient('user-1')).toBe(true);
    expect(service.getSyncCursor('user-1', 'ingredients')).toBe('1970-01-01T00:00:00.000Z');
    expect(service.getSyncCursor('user-1', 'inventory')).toBe('2026-01-01T00:00:00.000Z');
    expect(service.claimDemoIngredient('user-1')).toBe(false);
  });

  it('leaves a row this account already pushed alone, and another account\'s', () => {
    service.exec("UPDATE ingredients SET syncedAt = '2026-01-01T00:00:00.000Z'");
    service.claimDemoIngredient('user-1');
    expect(ids('SELECT id FROM ingredients')).toEqual(['ing-eggs']);

    service.exec("UPDATE ingredients SET syncedAt = NULL, userId = 'partner'");
    service.claimDemoIngredient('user-1');
    expect(ids('SELECT id, userId FROM ingredients')).toEqual(['ing-eggs partner']);
  });
});

describe('DbService recipe edits (real SQLite schema)', () => {
  let service: DbService;
  const line = (ingredientId: string, quantity: number, updatedAt = '2026-01-02T00:00:00.000Z') =>
    ({ recipeId: 'rec-1', ingredientId, quantity, unit: 'g', userId: 'user-1', createdAt: updatedAt, updatedAt });
  const rows = () => service.query<any>('SELECT ingredientId, quantity, isDeleted FROM recipe_ingredients ORDER BY ingredientId');

  beforeEach(async () => {
    const SQL = await initSqlJs({ locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}` });
    TestBed.configureTestingModule({
      providers: [DbService, { provide: AuthService, useValue: { getCurrentUserId: () => 'user-1' } }],
    });
    service = TestBed.inject(DbService);
    (service as any).db = new SQL.Database();
    (service as any).migrate();
    vi.spyOn(service, 'persist').mockResolvedValue(undefined);
    service.exec("INSERT INTO recipes (id, name, userId) VALUES ('rec-1', 'Soup', 'user-1')");
    service.addRecipeIngredient(line('carrot', 100));
    service.addRecipeIngredient(line('leek', 50));
    service.exec("UPDATE recipe_ingredients SET syncedAt = '2026-01-03T00:00:00.000Z'");
  });

  it('keeps an ingredient the edit still lists, drops one it does not, and queues both for sync', () => {
    service.transaction(() => {
      service.clearRecipeIngredients('rec-1', '2026-01-04T00:00:00.000Z');
      service.addRecipeIngredient(line('carrot', 300, '2026-01-04T00:00:00.000Z'));
    });

    expect(rows()).toEqual([
      { ingredientId: 'carrot', quantity: 300, isDeleted: 0 },
      { ingredientId: 'leek', quantity: 50, isDeleted: 1 },
    ]);
    expect(service.getChangedRecords<any>('recipe_ingredients').map(r => r.ingredientId).sort()).toEqual(['carrot', 'leek']);
  });

  it('leaves the recipe as it was when the save fails part-way', () => {
    expect(() => service.transaction(() => {
      service.clearRecipeIngredients('rec-1', '2026-01-04T00:00:00.000Z');
      service.addRecipeIngredient(line('carrot', null as any));
    })).toThrow(/NOT NULL/);

    expect(rows()).toEqual([
      { ingredientId: 'carrot', quantity: 100, isDeleted: 0 },
      { ingredientId: 'leek', quantity: 50, isDeleted: 0 },
    ]);
    service.exec("UPDATE recipes SET name = 'Stew' WHERE id = 'rec-1'"); // and the database still takes writes
    expect(service.query<any>('SELECT name FROM recipes')).toEqual([{ name: 'Stew' }]);
  });
});

describe('DbService household sharing on this device (real SQLite schema)', () => {
  let service: DbService;

  beforeEach(async () => {
    const SQL = await initSqlJs({ locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}` });
    TestBed.configureTestingModule({
      providers: [DbService, { provide: AuthService, useValue: { getCurrentUserId: () => 'me' } }],
    });
    service = TestBed.inject(DbService);
    (service as any).db = new SQL.Database();
    (service as any).migrate();
    vi.spyOn(service, 'persist').mockResolvedValue(undefined);
    for (const [id, owner] of [['mine', 'me'], ['theirs', 'partner'], ['stranger', 'someone-else']]) {
      service.exec('INSERT INTO ingredients (id, name, userId, updatedAt, syncedAt) VALUES (?, ?, ?, ?, ?)',
        [id, id, owner, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:01.000Z']);
    }
    service.exec('INSERT INTO nutrition_logs (id, userId, date, createdAt) VALUES (?, ?, ?, ?)', ['log-p', 'partner', '2026-01-01', '2026-01-01']);
  });

  const ids = (table: string) => service.queryByUser<any>(table).map(r => r.id).sort();
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  it('shows only the user\'s own rows without a household', () => {
    expect(ids('ingredients')).toEqual(['mine']);
  });

  it('includes household members\' rows in shared tables only', async () => {
    service.setHouseholdMembers(['me', 'partner']);
    await flush();

    expect(ids('ingredients')).toEqual(['mine', 'theirs']);
    expect(ids('nutrition_logs')).toEqual([]);
  });

  it('keeps members\' rows read-only and out of the push queue', async () => {
    service.setHouseholdMembers(['me', 'partner']);
    await flush();

    expect(service.canModify({ userId: 'partner' })).toBe(false);
    expect(service.canModify({ userId: 'me' })).toBe(true);
    expect(service.canModify({ userId: null })).toBe(true);
    expect(() => service.softDelete('ingredients', 'theirs')).toThrow('only they can change it');
    expect(() => service.updateIngredientDetails('theirs', {
      name: 'x', categoryId: null, defaultShelfLifeDays: null, notifyStartDays: null, notifyRepeatDays: null,
    })).toThrow('only they can change it');
    expect(service.getChangedRecords<any>('ingredients').map(r => r.id)).not.toContain('theirs');
  });

  it('queues a new member for a full pull without resetting the user\'s own cursors', async () => {
    service.setSyncCursor('me', 'ingredients', '2026-06-01T00:00:00Z');
    service.setHouseholdMembers(['me']);
    await flush();
    expect(service.getHouseholdBackfill('me')).toEqual([]);
    expect(service.hasSyncCursors('me')).toBe(true);

    service.setHouseholdMembers(['me', 'partner']);
    await flush();

    expect(service.getSyncCursor('me', 'ingredients')).toBe('2026-06-01T00:00:00Z');
    expect(service.getHouseholdBackfill('me')).toEqual(['partner']);

    service.clearHouseholdBackfill('me', ['partner']);
    expect(service.getHouseholdBackfill('me')).toEqual([]);
  });

  it('does not count household bookkeeping as sync history', async () => {
    service.setHouseholdMembers(['me', 'partner']);
    await flush();
    expect(service.hasSyncCursors('me')).toBe(false);
  });

  it('does nothing when the member set is unchanged', async () => {
    service.setHouseholdMembers(['partner', 'me']);
    await flush();
    service.setSyncCursor('me', 'ingredients', '2026-06-01T00:00:00Z');

    service.setHouseholdMembers(['me', 'partner']);
    await flush();

    expect(service.getSyncCursor('me', 'ingredients')).toBe('2026-06-01T00:00:00Z');
  });

  it('removes a former member\'s rows from this device when they leave, keeping other accounts\' data', async () => {
    service.setHouseholdMembers(['me', 'partner']);
    await flush();

    service.setHouseholdMembers(['me']);
    await flush();

    const all = (service as any).query('SELECT id FROM ingredients ORDER BY id').map((r: any) => r.id);
    expect(all).toEqual(['mine', 'stranger']);
    expect(ids('ingredients')).toEqual(['mine']);
    expect(service.getHouseholdBackfill('me')).toEqual([]);
  });

  it('tells open lists about the removed rows once they are gone, and not when a member joins', async () => {
    const seen: string[] = [];
    TestBed.inject(DataEventsService).on('ingredients', 'inventory', 'nutrition_logs').subscribe(e =>
      // What a list re-reading on the event would see.
      seen.push(`${e.table} ${e.operation} ${(service as any).query('SELECT id FROM ingredients ORDER BY id').map((r: any) => r.id)}`)
    );

    service.setHouseholdMembers(['me', 'partner']);
    await flush();
    expect(seen).toEqual([]);

    service.setHouseholdMembers(['me']);
    await flush();

    expect(seen).toEqual(['ingredients sync mine,stranger', 'inventory sync mine,stranger']);
  });

  it('keeps a former member\'s unsynced edits on a shared device, and resets their cursors', async () => {
    service.exec('INSERT INTO ingredients (id, name, userId, updatedAt) VALUES (?, ?, ?, ?)', ['theirs-dirty', 'x', 'partner', '2026-02-01T00:00:00.000Z']);
    service.setSyncCursor('partner', 'ingredients', '2026-06-01T00:00:00Z');
    service.setHouseholdMembers(['me', 'partner']);
    await flush();

    service.setHouseholdMembers(['me']);
    await flush();

    const all = (service as any).query('SELECT id FROM ingredients ORDER BY id').map((r: any) => r.id);
    expect(all).toEqual(['mine', 'stranger', 'theirs-dirty']);
    expect(service.getSyncCursor('partner', 'ingredients')).toBeNull();
  });
});

describe('DbService nutrition reads (real SQLite schema)', () => {
  let service: DbService;

  beforeEach(async () => {
    const SQL = await initSqlJs({ locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}` });
    TestBed.configureTestingModule({
      providers: [DbService, { provide: AuthService, useValue: { getCurrentUserId: () => 'me' } }],
    });
    service = TestBed.inject(DbService);
    (service as any).db = new SQL.Database();
    (service as any).migrate();
    vi.spyOn(service, 'persist').mockResolvedValue(undefined);
  });

  it('reads nutrition logs and goals, which have no soft-delete column', () => {
    service.exec('INSERT INTO nutrition_logs (id, userId, date, totalKcal, createdAt) VALUES (?, ?, ?, ?, ?)', ['l1', 'me', '2026-01-02', 500, '2026-01-02']);
    service.exec('INSERT INTO nutrition_goals (userId, dailyKcalGoal, updatedAt) VALUES (?, ?, ?)', ['me', 2000, '2026-01-01']);

    expect(service.getNutritionLogs('2026-01-02').map(l => l.id)).toEqual(['l1']);
    expect(service.getNutritionLogsForRange('2026-01-01', '2026-01-31').map(l => l.id)).toEqual(['l1']);
    expect(service.getNutritionGoals()?.dailyKcalGoal).toBe(2000);
  });
});

describe('DbService coalesced persistence (real SQLite schema)', () => {
  let service: DbService;
  let persist: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    const SQL = await initSqlJs({ locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}` });
    TestBed.configureTestingModule({
      providers: [DbService, { provide: AuthService, useValue: { getCurrentUserId: () => 'me' } }],
    });
    service = TestBed.inject(DbService);
    (service as any).db = new SQL.Database();
    (service as any).migrate();
    persist = vi.spyOn(service, 'persist').mockResolvedValue(undefined);
  });

  const write = (id: string) => service.exec('INSERT INTO ingredient_categories (id, name, userId) VALUES (?, ?, ?)', [id, id, 'me']);

  it('writes the file once for a burst of statements, and resolves every caller after the write', async () => {
    const pending = [write('a'), write('b'), write('c')];
    expect(persist).not.toHaveBeenCalled();

    await Promise.all(pending);

    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('writes again for changes made after the previous write', async () => {
    await write('a');
    await write('b');
    expect(persist).toHaveBeenCalledTimes(2);
  });

  it('flushes immediately when the page is hidden', async () => {
    const pending = write('a');
    const started = Date.now();

    window.dispatchEvent(new Event('pagehide'));
    await pending;

    expect(Date.now() - started).toBeLessThan(DbService.PERSIST_DELAY_MS);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('does nothing on flush when no write is scheduled', async () => {
    await service.flushPersist();
    expect(persist).not.toHaveBeenCalled();
  });

  it('settles callers even when the write fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    persist.mockRejectedValueOnce(new Error('quota exceeded'));

    await expect(write('a')).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith('Failed to save the local database', expect.any(Error));
  });

  it('keeps the data readable before the write happens', () => {
    void write('a');
    expect((service as any).query('SELECT id FROM ingredient_categories').map((r: any) => r.id)).toEqual(['a']);
  });
});

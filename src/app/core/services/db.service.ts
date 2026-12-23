import { Injectable, Injector, inject, signal } from '@angular/core';
import { UserFacingError } from './error-handler.service';
import initSqlJs from 'sql.js/dist/sql-wasm.js';
import { openDB } from 'idb';
import { AuthService } from './auth.service';
import { SnackbarService } from './snackbar.service';
import { TranslocoService } from '@jsverse/transloco';
import { DataEventsService, DataTable } from './data-events.service';

const DB_FILE = 'pantrypal.db';
const DB_FALLBACK = 'pantrypal-storage';
const DB_STORE = 'database';

export const DB_TABLE_COLUMNS: Record<string, readonly string[]> = {
  ingredient_categories: ['id', 'name', 'userId', 'syncedAt', 'version', 'isDeleted', 'createdAt', 'updatedAt'],
  ingredients: ['id', 'name', 'categoryId', 'defaultShelfLifeDays', 'notifyStartDays', 'notifyRepeatDays', 'barcode',
    'nutritionData', 'energyKcal', 'proteinG', 'carbsG', 'fatG', 'fiberG', 'sugarG', 'sodiumMg',
    'userId', 'syncedAt', 'version', 'isDeleted', 'createdAt', 'updatedAt'],
  inventory: ['id', 'ingredientId', 'quantity', 'unit', 'minRestock', 'expiry', 'location', 'barcode',
    'userId', 'syncedAt', 'version', 'isDeleted', 'createdAt', 'updatedAt'],
  recipes: ['id', 'name', 'steps', 'userId', 'syncedAt', 'version', 'isDeleted', 'createdAt', 'updatedAt',
    'sourceUrl', 'sourceName', 'importedAt', 'imageUrl', 'prepTime', 'cookTime', 'servings', 'notes'],
  recipe_ingredients: ['recipeId', 'ingredientId', 'quantity', 'unit', 'userId', 'syncedAt', 'version', 'isDeleted',
    'createdAt', 'updatedAt'],
  meal_plans: ['id', 'userId', 'date', 'mealType', 'recipeId', 'servings', 'notes', 'completed', 'syncedAt',
    'version', 'isDeleted', 'createdAt', 'updatedAt'],
  nutrition_goals: ['userId', 'dailyKcalGoal', 'proteinGoal', 'carbsGoal', 'fatGoal', 'fiberGoal', 'sugarGoal',
    'sodiumGoal', 'trackFiber', 'trackSugar', 'trackSodium', 'goalType', 'updatedAt'],
  nutrition_logs: ['id', 'userId', 'date', 'recipeId', 'mealType', 'servings', 'totalKcal', 'totalProtein',
    'totalCarbs', 'totalFat', 'totalFiber', 'totalSugar', 'totalSodium', 'notes', 'createdAt'],
  voice_settings: ['userId', 'enabled', 'language', 'continuousMode', 'updatedAt'],
  voice_command_log: ['id', 'userId', 'transcript', 'command', 'success', 'timestamp'],
  image_recognition_log: ['id', 'userId', 'imagePath', 'predictions', 'selectedLabel', 'confidence', 'userCorrected', 'timestamp'],
  sync_log: ['id', 'tableName', 'operation', 'recordId', 'timestamp', 'success', 'errorMessage'],
  user_settings: ['userId', 'language', 'updatedAt'],
};

const ALLOWED_TABLES = new Set(Object.keys(DB_TABLE_COLUMNS));

/** Tables whose rows household members can read (migration 004). Writes stay owner-only. */
export const HOUSEHOLD_SHARED_TABLES: ReadonlySet<string> = new Set([
  'ingredient_categories', 'ingredients', 'inventory', 'recipes', 'recipe_ingredients', 'meal_plans',
]);

export const SHARED_ROW_READ_ONLY_MESSAGE =
  'This item belongs to another household member, so only they can change it.';

/** The "Eggs" every device started with until 2026-12-22. claimDemoIngredient() gives it an id of the account's own before it syncs. */
export const DEMO_INGREDIENT_ID = 'ing-eggs';
/** Rows the user added with "Add sample data". Their ids end with the account's id too. See SampleDataService. */
export const SAMPLE_PREFIX = 'sample-';

/**
 * Pseudo-table names in sync_state: the household member set, members to backfill, and the last
 * complete sync. They start with `_`, which keeps them apart from the pull cursors.
 */
const HOUSEHOLD_STATE_KEY = '_household_members';
const HOUSEHOLD_BACKFILL_KEY = '_household_backfill';
const LAST_COMPLETE_SYNC_KEY = '_last_complete_sync';

/** English fallback for the app.persistenceUnavailable toast, used before translations load. */
const PERSISTENCE_UNAVAILABLE_MESSAGE =
  "This device can't save your changes right now. They will be lost when you close PantryPal.";

export const DATABASE_UNAVAILABLE_MESSAGE =
  'Local storage is unavailable in this browser, so changes cannot be saved.';

export interface IngredientInventoryRow {
  quantity: number;
  unit: string;
  expiry?: string;
}

export interface IngredientInventory {
  name: string | null;
  inventory: IngredientInventoryRow[];
}

export interface RecipeIngredientRow {
  ingredientId: string;
  quantity: number;
  unit: string;
  name: string | null;
}

export interface IngredientCategoryRow {
  id: string;
  name: string;
}

export interface RecipeSummaryRow {
  id: string;
  name: string;
  imageUrl?: string;
  servings?: number;
  ingredientCount: number;
}

export interface RecipeEditRow {
  id: string;
  name: string;
  steps?: string;
  servings?: number;
  prepTime?: number;
  cookTime?: number;
  imageUrl?: string;
  notes?: string;
}

export interface RecipeNutritionIngredientRow {
  ingredientId: string;
  name?: string;
  quantity: number;
  unit: string;
  energyKcal?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  fiberG?: number;
  sugarG?: number;
  sodiumMg?: number;
}

export interface ExpiringInventoryRow {
  id: string;
  ingredientId: string;
  expiry: string;
  name: string | null;
  notifyStartDays?: number;
  notifyRepeatDays?: number;
}

@Injectable({ providedIn: 'root' })
export class DbService {
  private auth = inject(AuthService);
  private snackbar = inject(SnackbarService, { optional: true });
  private injector = inject(Injector);
  private dataEvents = inject(DataEventsService);

  private SQL!: any;
  private db!: any;
  private persistenceWarningShown = false;
  private initialized = false;
  private persistenceAvailableSignal = signal(true);
  readonly persistenceAvailable = this.persistenceAvailableSignal.asReadonly();
  /** False when the SQLite engine itself could not start; the app cannot store anything. */
  private databaseAvailableSignal = signal(true);
  readonly databaseAvailable = this.databaseAvailableSignal.asReadonly();
  /** Other members of the current user's household (excluding the user). */
  private householdMemberIds: string[] = [];
  // Deduplicates concurrent init() calls (BUG-02)
  private initPromise: Promise<void> | null = null;

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._doInit().finally(() => { this.initPromise = null; });
    return this.initPromise;
  }

  private async _doInit(): Promise<void> {
    try {
      this.SQL = await initSqlJs({ locateFile: (file: string) => new URL(`assets/${file}`, document.baseURI).toString() });
      // this.SQL = await initSqlJs({ locateFile: (file: string) => `assets/${file}` });
      const file = await this.readFromOPFS(DB_FILE);
      this.db = new this.SQL.Database(file ?? undefined);
      this.migrate();
      // Mark initialized only after all async work succeeds
      this.initialized = true;
    } catch (e) {
      // Without the SQLite engine nothing can be stored. Fail visibly rather than
      // pretending to work with a partial stand-in store.
      console.error('Local database engine failed to start', e);
      this.db = null;
      this.databaseAvailableSignal.set(false);
      this.initialized = true;
    }
  }

  private migrate() {
    // Create tables with sync metadata columns
    this.db.run(`
      CREATE TABLE IF NOT EXISTS ingredient_categories (
        id TEXT PRIMARY KEY,
        name TEXT,
        userId TEXT,
        syncedAt TEXT,
        version INTEGER DEFAULT 1,
        isDeleted INTEGER DEFAULT 0,
        createdAt TEXT,
        updatedAt TEXT
      );

      CREATE TABLE IF NOT EXISTS ingredients (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        categoryId TEXT,
        defaultShelfLifeDays INTEGER,
        notifyStartDays INTEGER,
        notifyRepeatDays INTEGER,
        userId TEXT,
        syncedAt TEXT,
        version INTEGER DEFAULT 1,
        isDeleted INTEGER DEFAULT 0,
        createdAt TEXT,
        updatedAt TEXT
      );

      CREATE TABLE IF NOT EXISTS inventory (
        id TEXT PRIMARY KEY,
        ingredientId TEXT NOT NULL,
        quantity REAL NOT NULL,
        unit TEXT NOT NULL,
        minRestock REAL NOT NULL,
        expiry TEXT,
        location TEXT,
        barcode TEXT,
        userId TEXT,
        syncedAt TEXT,
        version INTEGER DEFAULT 1,
        isDeleted INTEGER DEFAULT 0,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS recipes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        steps TEXT,
        userId TEXT,
        syncedAt TEXT,
        version INTEGER DEFAULT 1,
        isDeleted INTEGER DEFAULT 0,
        createdAt TEXT,
        updatedAt TEXT
      );

      CREATE TABLE IF NOT EXISTS recipe_ingredients (
        recipeId TEXT NOT NULL,
        ingredientId TEXT NOT NULL,
        quantity REAL NOT NULL,
        unit TEXT NOT NULL,
        userId TEXT,
        syncedAt TEXT,
        version INTEGER DEFAULT 1,
        isDeleted INTEGER DEFAULT 0,
        createdAt TEXT,
        updatedAt TEXT,
        PRIMARY KEY (recipeId, ingredientId),
        FOREIGN KEY (recipeId) REFERENCES recipes(id) ON DELETE CASCADE,
        FOREIGN KEY (ingredientId) REFERENCES ingredients(id) ON DELETE RESTRICT
      );

      CREATE TABLE IF NOT EXISTS meal_plans (
        id TEXT PRIMARY KEY,
        userId TEXT,
        date TEXT NOT NULL,
        mealType TEXT NOT NULL,
        recipeId TEXT,
        servings INTEGER DEFAULT 1,
        notes TEXT,
        completed INTEGER DEFAULT 0,
        syncedAt TEXT,
        version INTEGER DEFAULT 1,
        isDeleted INTEGER DEFAULT 0,
        createdAt TEXT,
        updatedAt TEXT,
        FOREIGN KEY (recipeId) REFERENCES recipes(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_meal_plans_date ON meal_plans(date);
      CREATE INDEX IF NOT EXISTS idx_meal_plans_user_date ON meal_plans(userId, date);

      CREATE TABLE IF NOT EXISTS nutrition_goals (
        userId TEXT PRIMARY KEY,
        dailyKcalGoal REAL,
        proteinGoal REAL,
        carbsGoal REAL,
        fatGoal REAL,
        fiberGoal REAL,
        sugarGoal REAL,
        sodiumGoal REAL,
        updatedAt TEXT
      );

      CREATE TABLE IF NOT EXISTS nutrition_logs (
        id TEXT PRIMARY KEY,
        userId TEXT NOT NULL,
        date TEXT NOT NULL,
        recipeId TEXT,
        mealType TEXT,
        servings REAL DEFAULT 1,
        totalKcal REAL,
        totalProtein REAL,
        totalCarbs REAL,
        totalFat REAL,
        totalFiber REAL,
        totalSugar REAL,
        totalSodium REAL,
        notes TEXT,
        createdAt TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_nutrition_logs_user_date ON nutrition_logs(userId, date);

      CREATE TABLE IF NOT EXISTS voice_settings (
        userId TEXT PRIMARY KEY,
        enabled INTEGER DEFAULT 1,
        language TEXT DEFAULT 'en-US',
        continuousMode INTEGER DEFAULT 0,
        updatedAt TEXT
      );

      CREATE TABLE IF NOT EXISTS voice_command_log (
        id TEXT PRIMARY KEY,
        userId TEXT,
        transcript TEXT NOT NULL,
        command TEXT,
        success INTEGER,
        timestamp TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_voice_command_log_user ON voice_command_log(userId);

      CREATE TABLE IF NOT EXISTS image_recognition_log (
        id TEXT PRIMARY KEY,
        userId TEXT,
        imagePath TEXT,
        predictions TEXT,
        selectedLabel TEXT,
        confidence REAL,
        userCorrected INTEGER DEFAULT 0,
        timestamp TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_image_recognition_log_user ON image_recognition_log(userId);

      CREATE TABLE IF NOT EXISTS sync_log (
        id TEXT PRIMARY KEY,
        tableName TEXT NOT NULL,
        operation TEXT NOT NULL,
        recordId TEXT,
        timestamp TEXT,
        success INTEGER,
        errorMessage TEXT
      );
    `);

    // Add sync columns to existing tables if they don't exist (migration)
    this.addColumnIfNotExists('ingredient_categories', 'userId', 'TEXT');
    this.addColumnIfNotExists('ingredient_categories', 'syncedAt', 'TEXT');
    this.addColumnIfNotExists('ingredient_categories', 'version', 'INTEGER DEFAULT 1');
    this.addColumnIfNotExists('ingredient_categories', 'isDeleted', 'INTEGER DEFAULT 0');
    this.addColumnIfNotExists('ingredient_categories', 'createdAt', 'TEXT');
    this.addColumnIfNotExists('ingredient_categories', 'updatedAt', 'TEXT');

    this.addColumnIfNotExists('ingredients', 'userId', 'TEXT');
    this.addColumnIfNotExists('ingredients', 'syncedAt', 'TEXT');
    this.addColumnIfNotExists('ingredients', 'version', 'INTEGER DEFAULT 1');
    this.addColumnIfNotExists('ingredients', 'isDeleted', 'INTEGER DEFAULT 0');
    this.addColumnIfNotExists('ingredients', 'createdAt', 'TEXT');
    this.addColumnIfNotExists('ingredients', 'updatedAt', 'TEXT');
    this.addColumnIfNotExists('ingredients', 'barcode', 'TEXT');
    this.addColumnIfNotExists('ingredients', 'nutritionData', 'TEXT');
    this.addColumnIfNotExists('ingredients', 'energyKcal', 'REAL');
    this.addColumnIfNotExists('ingredients', 'proteinG', 'REAL');
    this.addColumnIfNotExists('ingredients', 'carbsG', 'REAL');
    this.addColumnIfNotExists('ingredients', 'fatG', 'REAL');
    this.addColumnIfNotExists('ingredients', 'fiberG', 'REAL');
    this.addColumnIfNotExists('ingredients', 'sugarG', 'REAL');
    this.addColumnIfNotExists('ingredients', 'sodiumMg', 'REAL');

    this.addColumnIfNotExists('inventory', 'userId', 'TEXT');
    this.addColumnIfNotExists('inventory', 'syncedAt', 'TEXT');
    this.addColumnIfNotExists('inventory', 'version', 'INTEGER DEFAULT 1');
    this.addColumnIfNotExists('inventory', 'isDeleted', 'INTEGER DEFAULT 0');
    this.migrateInventoryBarcodeIndex();

    this.addColumnIfNotExists('recipes', 'userId', 'TEXT');
    this.addColumnIfNotExists('recipes', 'syncedAt', 'TEXT');
    this.addColumnIfNotExists('recipes', 'version', 'INTEGER DEFAULT 1');
    this.addColumnIfNotExists('recipes', 'isDeleted', 'INTEGER DEFAULT 0');
    this.addColumnIfNotExists('recipes', 'sourceUrl', 'TEXT');
    this.addColumnIfNotExists('recipes', 'sourceName', 'TEXT');
    this.addColumnIfNotExists('recipes', 'importedAt', 'TEXT');
    this.addColumnIfNotExists('recipes', 'imageUrl', 'TEXT');
    this.addColumnIfNotExists('recipes', 'prepTime', 'INTEGER');
    this.addColumnIfNotExists('recipes', 'cookTime', 'INTEGER');
    this.addColumnIfNotExists('recipes', 'servings', 'INTEGER');
    this.addColumnIfNotExists('recipes', 'notes', 'TEXT');

    this.addColumnIfNotExists('recipe_ingredients', 'userId', 'TEXT');
    this.addColumnIfNotExists('recipe_ingredients', 'syncedAt', 'TEXT');
    this.addColumnIfNotExists('recipe_ingredients', 'version', 'INTEGER DEFAULT 1');
    this.addColumnIfNotExists('recipe_ingredients', 'isDeleted', 'INTEGER DEFAULT 0');
    this.addColumnIfNotExists('recipe_ingredients', 'createdAt', 'TEXT');
    this.addColumnIfNotExists('recipe_ingredients', 'updatedAt', 'TEXT');

    this.addColumnIfNotExists('meal_plans', 'userId', 'TEXT');
    this.addColumnIfNotExists('meal_plans', 'syncedAt', 'TEXT');
    this.addColumnIfNotExists('meal_plans', 'version', 'INTEGER DEFAULT 1');
    this.addColumnIfNotExists('meal_plans', 'isDeleted', 'INTEGER DEFAULT 0');
    this.addColumnIfNotExists('meal_plans', 'createdAt', 'TEXT');
    this.addColumnIfNotExists('meal_plans', 'updatedAt', 'TEXT');

    // Per-user, per-table pull cursors. Kept out of the synced tables so the cursor
    // never travels to Supabase as a column.
    this.db.run(`
      CREATE TABLE IF NOT EXISTS sync_state (
        userId TEXT NOT NULL,
        tableName TEXT NOT NULL,
        pullCursor TEXT,
        updatedAt TEXT,
        PRIMARY KEY (userId, tableName)
      );
    `);

    // User settings for language preferences
    this.db.run(`
      CREATE TABLE IF NOT EXISTS user_settings (
        userId TEXT PRIMARY KEY,
        language TEXT DEFAULT 'en',
        updatedAt TEXT
      );
    `);

    // Nutrition goals extended columns
    this.addColumnIfNotExists('nutrition_goals', 'trackFiber', 'INTEGER DEFAULT 0');
    this.addColumnIfNotExists('nutrition_goals', 'trackSugar', 'INTEGER DEFAULT 0');
    this.addColumnIfNotExists('nutrition_goals', 'trackSodium', 'INTEGER DEFAULT 0');
    this.addColumnIfNotExists('nutrition_goals', 'goalType', "TEXT DEFAULT 'custom'");
  }

  private migrateInventoryBarcodeIndex(): void {
    try {
      this.db.run(`
        UPDATE inventory
        SET barcode = NULL
        WHERE barcode IS NOT NULL AND barcode != ''
          AND rowid NOT IN (
            SELECT MIN(rowid)
            FROM inventory
            WHERE barcode IS NOT NULL AND barcode != ''
            GROUP BY COALESCE(userId, ''), barcode
          )
      `);
      this.db.run('DROP INDEX IF EXISTS idx_inventory_user_barcode');
      this.db.run(`
        CREATE UNIQUE INDEX idx_inventory_user_barcode
          ON inventory (COALESCE(userId, ''), barcode)
          WHERE barcode IS NOT NULL AND barcode != ''
            AND (isDeleted IS NULL OR isDeleted = 0)
      `);
    } catch (error) {
      console.warn('Could not create the inventory barcode uniqueness index', error);
    }
  }

  /**
   * Add a column to a table if it doesn't already exist
   */
  private addColumnIfNotExists(table: string, column: string, type: string): void {
    try {
      this.assertAllowedTable(table);
      this.assertAllowedColumn(table, column);
      // Check if column exists
      // NOTE: PRAGMA statements cannot use parameterized binding — the table
      // name must be a string literal. Callers must never pass user-controlled
      // values here; this method is only called from the internal migrate() path.
      const result = this.db.exec(`PRAGMA table_info(${table})`);

      if (result.length > 0 && result[0].values) {
        const columns = result[0].values.map((row: any[]) => row[1]); // column name is at index 1

        if (!columns.includes(column)) {
          this.db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
          console.log(`Added column ${column} to ${table}`);
        }
      }
    } catch (error) {
      console.error(`Failed to add column ${column} to ${table}:`, error);
    }
  }

  query<T = any>(sql: string, params: any[] = []): T[] {
    if (!this.db) {
      // Not initialized yet, or the engine is unavailable: there is no data to read.
      return [];
    }

    const stmt = this.db.prepare(sql);

    stmt.bind(params);

    const rows: any[] = [];

    while (stmt.step())
      rows.push(stmt.getAsObject());

    stmt.free();

    return rows as T[];
  }

  getIngredientInventory(ingredientId: string): IngredientInventory {
    const ingredient = this.queryByUser<{ name: string }>('ingredients', 'id = ?', [ingredientId])[0];
    const inventory = this.queryByUser<IngredientInventoryRow>(
      'inventory',
      'ingredientId = ?',
      [ingredientId]
    );

    return { name: ingredient?.name ?? null, inventory };
  }

  getIngredientCategories(): IngredientCategoryRow[] {
    return this.queryByUser<IngredientCategoryRow>('ingredient_categories')
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  /** Ingredients for pickers. `category` is the category row's name, or null when there is no row: the view names it. */
  getAvailableIngredients(): Array<{ id: string; name: string; categoryId: string | null; category: string | null }> {
    const categories = new Map(
      this.getIngredientCategories().map(category => [category.id, category.name])
    );
    return this.queryByUser<{ id: string; name: string; categoryId?: string }>('ingredients')
      .map(ingredient => ({
        id: ingredient.id,
        name: ingredient.name,
        categoryId: ingredient.categoryId ?? null,
        category: categories.get(ingredient.categoryId ?? '') ?? null,
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  getRecipesWithIngredientCounts(): RecipeSummaryRow[] {
    const recipes = this.queryByUser<RecipeSummaryRow>('recipes');
    return recipes.map(recipe => ({
      ...recipe,
      ingredientCount: this.getRecipeIngredients(recipe.id).length,
    }));
  }

  getRecipe(recipeId: string): RecipeEditRow | undefined {
    return this.queryByUser<RecipeEditRow>('recipes', 'id = ?', [recipeId])[0];
  }

  getMealPlan(mealPlanId: string): any | undefined {
    return this.queryByUser<any>('meal_plans', 'id = ?', [mealPlanId])[0];
  }

  getRecipeNutritionIngredients(recipeId: string): RecipeNutritionIngredientRow[] {
    const ingredients = new Map(
      this.queryByUser<any>('ingredients').map(ingredient => [ingredient.id, ingredient])
    );
    return this.getRecipeIngredients(recipeId).map(recipeIngredient => {
      const nutrition = ingredients.get(recipeIngredient.ingredientId) ?? {};
      return {
        ingredientId: recipeIngredient.ingredientId,
        name: nutrition.name,
        quantity: recipeIngredient.quantity,
        unit: recipeIngredient.unit,
        energyKcal: nutrition.energyKcal,
        proteinG: nutrition.proteinG,
        carbsG: nutrition.carbsG,
        fatG: nutrition.fatG,
        fiberG: nutrition.fiberG,
        sugarG: nutrition.sugarG,
        sodiumMg: nutrition.sodiumMg,
      };
    });
  }

  getNutritionLogs(date: string): any[] {
    return this.queryByUser<any>('nutrition_logs', 'date = ?', [date]);
  }

  getNutritionLogsForRange(startDate: string, endDate: string): any[] {
    return this.queryByUser<any>('nutrition_logs', 'date >= ? AND date <= ?', [startDate, endDate])
      .sort((left, right) => `${right.date}${right.createdAt ?? ''}`.localeCompare(`${left.date}${left.createdAt ?? ''}`));
  }

  getNutritionGoals(): any | undefined {
    return this.queryByUser<any>('nutrition_goals')[0];
  }

  getExpiringInventory(): ExpiringInventoryRow[] {
    const ingredients = new Map(
      this.queryByUser<any>('ingredients').map(ingredient => [ingredient.id, ingredient])
    );
    return this.queryByUser<any>('inventory', 'expiry IS NOT NULL')
      .map(item => ({
        id: item.id,
        ingredientId: item.ingredientId,
        expiry: item.expiry,
        name: ingredients.get(item.ingredientId)?.name ?? null,
        notifyStartDays: ingredients.get(item.ingredientId)?.notifyStartDays,
        notifyRepeatDays: ingredients.get(item.ingredientId)?.notifyRepeatDays,
      }));
  }

  getRecipesUsingIngredients(ingredientIds: readonly string[]): Array<{ id: string; name: string; matchedIngredientIds: string[] }> {
    if (ingredientIds.length === 0) return [];
    const wanted = new Set(ingredientIds);
    return this.queryByUser<{ id: string; name: string }>('recipes')
      .map(recipe => ({
        ...recipe,
        matchedIngredientIds: this.getRecipeIngredients(recipe.id)
          .map(ingredient => ingredient.ingredientId)
          .filter(ingredientId => wanted.has(ingredientId)),
      }))
      .filter(recipe => recipe.matchedIngredientIds.length > 0);
  }

  getIngredientsByIds(ingredientIds: readonly string[]): Array<{ id: string; name: string }> {
    if (ingredientIds.length === 0) return [];

    const placeholders = ingredientIds.map(() => '?').join(',');
    return this.queryByUser<{ id: string; name: string }>(
      'ingredients',
      `id IN (${placeholders})`,
      [...ingredientIds]
    );
  }

  getRecipeIngredients(recipeId: string): RecipeIngredientRow[] {
    const ingredients = new Map(
      this.queryByUser<{ id: string; name: string }>('ingredients')
        .map(ingredient => [ingredient.id, ingredient.name])
    );

    return this.queryByUser<Omit<RecipeIngredientRow, 'name'>>(
      'recipe_ingredients',
      'recipeId = ?',
      [recipeId]
    ).map(ingredient => ({
      ...ingredient,
      name: ingredients.get(ingredient.ingredientId) ?? null,
    }));
  }

  getInventoryForIngredient(ingredientId: string): Array<{ id: string; quantity: number; unit: string; expiry?: string | null; userId?: string | null }> {
    return this.queryByUser<{ id: string; quantity: number; unit: string; expiry?: string | null; userId?: string | null }>(
      'inventory',
      'ingredientId = ? AND quantity > 0',
      [ingredientId]
    );
  }

  createInventoryItem(item: {
    id: string; ingredientId: string; quantity: number; unit: string; minRestock: number;
    expiry: string | null; location: string | null; barcode: string | null; createdAt: string; updatedAt: string;
  }): void {
    // Owned by the signed-in user (NULL for guest data), so it is listed and synced.
    this.exec(
      'INSERT INTO inventory (id, ingredientId, quantity, unit, minRestock, expiry, location, barcode, userId, version, isDeleted, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [
        item.id, item.ingredientId, item.quantity, item.unit, item.minRestock,
        item.expiry, item.location, item.barcode, this.getCurrentUserId(), 1, 0, item.createdAt, item.updatedAt,
      ]
    );
  }

  updateInventoryItemDetails(id: string, item: {
    ingredientId: string; quantity: number; unit: string; minRestock: number;
    expiry: string | null; location: string | null; barcode: string | null; updatedAt: string;
  }): void {
    this.assertCanModify('inventory', 'id = ?', [id]);
    this.exec(
      'UPDATE inventory SET ingredientId=?, quantity=?, unit=?, minRestock=?, expiry=?, location=?, barcode=?, updatedAt=? WHERE id=?',
      [
        item.ingredientId, item.quantity, item.unit, item.minRestock,
        item.expiry, item.location, item.barcode, item.updatedAt, id,
      ]
    );
  }

  /** Set an inventory row's quantity directly, e.g. when deducting stock consumed by a cooked meal. */
  setInventoryQuantity(id: string, quantity: number, updatedAt: string): void {
    this.assertCanModify('inventory', 'id = ?', [id]);
    this.exec(
      'UPDATE inventory SET quantity = ?, updatedAt = ?, version = version + 1 WHERE id = ?',
      [quantity, updatedAt, id]
    );
  }

  createIngredient(item: {
    id: string; name: string; categoryId: string | null;
    defaultShelfLifeDays: number | null; notifyStartDays: number | null; notifyRepeatDays: number | null;
  }): void {
    const now = new Date().toISOString();
    // Owned by the signed-in user (NULL for guest data), so it is listed and synced.
    this.exec(
      'INSERT INTO ingredients (id, name, categoryId, defaultShelfLifeDays, notifyStartDays, notifyRepeatDays, userId, version, isDeleted, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [item.id, item.name, item.categoryId, item.defaultShelfLifeDays, item.notifyStartDays, item.notifyRepeatDays,
        this.getCurrentUserId(), 1, 0, now, now]
    );
  }

  updateIngredientDetails(id: string, item: {
    name: string; categoryId: string | null;
    defaultShelfLifeDays: number | null; notifyStartDays: number | null; notifyRepeatDays: number | null;
  }): void {
    this.assertCanModify('ingredients', 'id = ?', [id]);
    this.exec(
      'UPDATE ingredients SET name=?, categoryId=?, defaultShelfLifeDays=?, notifyStartDays=?, notifyRepeatDays=?, updatedAt=? WHERE id=?',
      [item.name, item.categoryId, item.defaultShelfLifeDays, item.notifyStartDays, item.notifyRepeatDays, new Date().toISOString(), id]
    );
  }

  createRecipe(data: {
    id: string; name: string; steps: string; servings: number; prepTime: number | null; cookTime: number | null;
    imageUrl: string | null; notes: string | null; userId: string; createdAt: string; updatedAt: string;
  }): void {
    this.exec(
      `INSERT INTO recipes (id, name, steps, servings, prepTime, cookTime, imageUrl, notes, userId, version, isDeleted, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.id, data.name, data.steps, data.servings, data.prepTime, data.cookTime,
        data.imageUrl, data.notes, data.userId, 1, 0, data.createdAt, data.updatedAt,
      ]
    );
  }

  createImportedRecipe(data: {
    id: string; name: string; steps: string; userId: string; sourceUrl: string; sourceName: string | null;
    importedAt: string; imageUrl: string | null; prepTime: number | null; cookTime: number | null;
    servings: number | null; createdAt: string; updatedAt: string;
  }): void {
    this.exec(
      `INSERT INTO recipes (id, name, steps, userId, sourceUrl, sourceName, importedAt, imageUrl, prepTime, cookTime, servings, version, isDeleted, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.id, data.name, data.steps, data.userId, data.sourceUrl, data.sourceName, data.importedAt,
        data.imageUrl, data.prepTime, data.cookTime, data.servings, 1, 0, data.createdAt, data.updatedAt,
      ]
    );
  }

  updateRecipeDetails(id: string, data: {
    name: string; steps: string; servings: number; prepTime: number | null; cookTime: number | null;
    imageUrl: string | null; notes: string | null; updatedAt: string;
  }): void {
    this.assertCanModify('recipes', 'id = ?', [id]);
    this.exec(
      `UPDATE recipes
       SET name = ?, steps = ?, servings = ?, prepTime = ?, cookTime = ?, imageUrl = ?, notes = ?,
           updatedAt = ?, version = version + 1
       WHERE id = ?`,
      [data.name, data.steps, data.servings, data.prepTime, data.cookTime, data.imageUrl, data.notes, data.updatedAt, id]
    );
  }

  /** Soft-delete every recipe_ingredients row for a recipe, typically before rewriting them on edit. */
  clearRecipeIngredients(recipeId: string, updatedAt: string): void {
    this.assertCanModify('recipes', 'id = ?', [recipeId]);
    this.exec(
      'UPDATE recipe_ingredients SET isDeleted = 1, updatedAt = ? WHERE recipeId = ?',
      [updatedAt, recipeId]
    );
  }

  /** Permanently remove every recipe_ingredients row for a recipe, e.g. when the recipe itself is deleted. */
  deleteRecipeIngredientsByRecipe(recipeId: string): void {
    this.assertCanModify('recipes', 'id = ?', [recipeId]);
    this.exec('DELETE FROM recipe_ingredients WHERE recipeId = ?', [recipeId]);
  }

  /**
   * Add an ingredient to a recipe. An edit soft-deletes the old rows first and the row's key is
   * (recipeId, ingredientId), so an ingredient the edit keeps revives its row.
   */
  addRecipeIngredient(data: {
    recipeId: string; ingredientId: string; quantity: number; unit: string; userId: string;
    createdAt: string; updatedAt: string;
  }): void {
    this.exec(
      `INSERT INTO recipe_ingredients (recipeId, ingredientId, quantity, unit, userId, version, isDeleted, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(recipeId, ingredientId) DO UPDATE SET
         quantity = excluded.quantity, unit = excluded.unit, userId = excluded.userId,
         version = version + 1, isDeleted = 0, updatedAt = excluded.updatedAt`,
      [data.recipeId, data.ingredientId, data.quantity, data.unit, data.userId, 1, 0, data.createdAt, data.updatedAt]
    );
  }

  exec(sql: string, params: any[] = []) {
    if (!this.db) {
      throw new Error(DATABASE_UNAVAILABLE_MESSAGE);
    }
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    stmt.step();
    stmt.free();
    return this.schedulePersist();
  }

  /**
   * Run several writes as one: if any of them throws, none is kept. `write` must be synchronous.
   */
  transaction<T>(write: () => T): T {
    if (!this.db) {
      throw new Error(DATABASE_UNAVAILABLE_MESSAGE);
    }
    this.db.run('BEGIN TRANSACTION');
    try {
      const result = write();
      this.db.run('COMMIT');
      return result;
    } catch (error) {
      this.db.run('ROLLBACK');
      throw error;
    }
  }

  /**
   * Execute multiple SQL statements in a transaction
   * @param statements Array of SQL statements with their parameters
   * @returns Promise that resolves when all statements are executed and persisted
   */
  execBatch(statements: Array<{ sql: string; params: any[] }>): Promise<void> {
    if (!this.db) {
      return Promise.reject(new Error(DATABASE_UNAVAILABLE_MESSAGE));
    }

    try {
      // Start transaction
      this.db.run('BEGIN TRANSACTION');

      // Execute all statements
      for (const stmt of statements) {
        const prepared = this.db.prepare(stmt.sql);
        prepared.bind(stmt.params);
        prepared.step();
        prepared.free();
      }

      // Commit transaction
      this.db.run('COMMIT');

      // Persist once at the end (coalesced with other writes)
      return this.schedulePersist();
    } catch (error) {
      // Rollback on error
      if (this.db) {
        try {
          this.db.run('ROLLBACK');
        } catch (rollbackError) {
          console.error('Failed to rollback transaction:', rollbackError);
        }
      }
      throw error;
    }
  }

  /**
   * Bulk insert rows into a table
   * @param table Table name
   * @param rows Array of row objects
   * @param columns Array of column names
   * @returns Promise that resolves when all rows are inserted
   */
  bulkInsert(table: string, rows: any[], columns: string[]): Promise<void> {
    this.assertAllowedColumns(table, columns);
    const statements = rows.map(row => {
      const placeholders = columns.map(() => '?').join(',');
      const values = columns.map(col => row[col] ?? null);

      return {
        sql: `INSERT INTO ${table} (${columns.join(',')}) VALUES (${placeholders})`,
        params: values
      };
    });

    return this.execBatch(statements);
  }

  /**
   * Bulk update rows in a table
   * @param table Table name
   * @param rows Array of row objects with id property
   * @param columns Array of column names to update (excluding id)
   * @param idColumn Name of the ID column (default: 'id')
   * @returns Promise that resolves when all rows are updated
   */
  bulkUpdate(table: string, rows: any[], columns: string[], idColumn = 'id'): Promise<void> {
    this.assertAllowedColumns(table, columns);
    this.assertAllowedColumn(table, idColumn);
    const statements = rows.map(row => {
      const setClause = columns.map(col => `${col}=?`).join(',');
      const values = [...columns.map(col => row[col] ?? null), row[idColumn]];

      return {
        sql: `UPDATE ${table} SET ${setClause} WHERE ${idColumn}=?`,
        params: values
      };
    });

    return this.execBatch(statements);
  }

  /**
   * Bulk delete rows from a table
   * @param table Table name
   * @param ids Array of IDs to delete
   * @param idColumn Name of the ID column (default: 'id')
   * @returns Promise that resolves when all rows are deleted
   */
  bulkDelete(table: string, ids: string[], idColumn = 'id'): Promise<void> {
    this.assertAllowedTable(table);
    this.assertAllowedColumn(table, idColumn);
    const statements = ids.map(id => ({
      sql: `DELETE FROM ${table} WHERE ${idColumn}=?`,
      params: [id]
    }));

    return this.execBatch(statements);
  }

  /** Delay before writing the database file, so bursts of writes produce one file write. */
  static readonly PERSIST_DELAY_MS = 250;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPersist: Promise<void> | null = null;
  private resolvePendingPersist: (() => void) | null = null;
  /** Serializes file writes so two exports never write the same file at once. */
  private persistChain: Promise<void> = Promise.resolve();
  private flushListenersRegistered = false;

  /**
   * Write the database file soon. Every write within PERSIST_DELAY_MS shares one file write;
   * the returned promise settles once the data is saved (or saving was skipped).
   */
  schedulePersist(): Promise<void> {
    this.registerFlushListeners();
    if (!this.pendingPersist) {
      this.pendingPersist = new Promise<void>(resolve => { this.resolvePendingPersist = resolve; });
      this.persistTimer = setTimeout(() => void this.flushPersist(), DbService.PERSIST_DELAY_MS);
    }
    return this.pendingPersist;
  }

  /** Write any scheduled changes now, e.g. when the page is being hidden or closed. */
  flushPersist(): Promise<void> {
    if (this.persistTimer !== null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    const resolve = this.resolvePendingPersist;
    if (!resolve) {
      return this.persistChain;
    }
    this.pendingPersist = null;
    this.resolvePendingPersist = null;
    this.persistChain = this.persistChain
      .then(() => this.persist())
      .catch(error => console.error('Failed to save the local database', error))
      .finally(resolve);
    return this.persistChain;
  }

  private registerFlushListeners(): void {
    if (this.flushListenersRegistered || typeof window === 'undefined') return;
    this.flushListenersRegistered = true;
    const flush = () => void this.flushPersist();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }

  async persist() {
    // The in-memory database keeps working when it cannot be saved; only skip the write.
    if (!this.db || !this.persistenceAvailableSignal()) return;
    const data = this.db.export();
    await this.writeToOPFS(DB_FILE, data);
  }

  private async rootDir() { return await (navigator as any).storage.getDirectory(); }
  private async readFromOPFS(name: string): Promise<Uint8Array | null> {
    try {
      const dir = await this.rootDir();
      const handle = await dir.getFileHandle(name, { create: false });
      const file = await handle.getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch (opfsError) {
      try {
        const fallback = await openDB(DB_FALLBACK, 1, {
          upgrade(db) { db.createObjectStore(DB_STORE); },
        });
        const data = await fallback.get(DB_STORE, name) as Uint8Array | undefined;
        fallback.close();
        return data ?? null;
      } catch (indexedDbError) {
        console.warn('Database storage could not be read', { opfsError, indexedDbError });
        return null;
      }
    }
  }
  private async writeToOPFS(name: string, data: Uint8Array) {
    try {
      const dir = await this.rootDir();
      const handle = await dir.getFileHandle(name, { create: true });
      if ('createSyncAccessHandle' in (handle as any)) {
          const access = await (handle as any).createSyncAccessHandle();
        await access.truncate(0);
        await access.write(data, { at: 0 });
        await access.flush();
        await access.close();
      } else if ('createWritable' in handle) {
          const writable = await (handle as any).createWritable();
        await writable.write(data as Uint8Array);
        await writable.close();
      } else {
        throw new Error('OPFS writable handle unavailable');
      }
    } catch (opfsError) {
      try {
        const fallback = await openDB(DB_FALLBACK, 1, {
          upgrade(db) { db.createObjectStore(DB_STORE); },
        });
        await fallback.put(DB_STORE, data, name);
        fallback.close();
      } catch (indexedDbError) {
        this.markPersistenceUnavailable();
        console.warn('Database persistence unavailable; using memory-only mode', {
          opfsError,
          indexedDbError,
        });
      }
    }
  }

  private markPersistenceUnavailable(): void {
    this.persistenceAvailableSignal.set(false);

    if (!this.persistenceWarningShown) {
      this.persistenceWarningShown = true;
      this.snackbar?.warning(this.persistenceWarning());
    }
  }

  /**
   * The warning in the active language. Transloco is looked up here, not
   * injected, so building the database never depends on the translation stack.
   */
  private persistenceWarning(): string {
    const key = 'app.persistenceUnavailable';
    try {
      const text = this.injector.get(TranslocoService, null)?.translate(key);
      if (text && text !== key) return text;
    } catch {
      // Translations are not available yet: fall back to English.
    }
    return PERSISTENCE_UNAVAILABLE_MESSAGE;
  }

  // ============ Multi-User & Sync Helper Methods ============

  /**
   * Get current user ID from auth service
   */
  getCurrentUserId(): string | null {
    return this.auth.getCurrentUserId();
  }

  /** True when the current user (or a guest, for guest rows) may change this row. */
  canModify(row: { userId?: string | null } | null | undefined): boolean {
    if (!row) return true;
    const owner = row.userId ?? null;
    return owner === null || owner === '' || owner === this.getCurrentUserId();
  }

  /** Throw when the row with this id belongs to another household member. */
  assertRowEditable(table: string, id: string): void {
    this.assertAllowedTable(table);
    this.assertCanModify(table, 'id = ?', [id]);
  }

  /** Throw when a row belongs to another household member; the server would reject the change anyway. */
  private assertCanModify(table: string, where: string, params: any[]): void {
    if (!this.db || !this.getCurrentUserId()) return;
    for (const row of this.query<{ userId: string | null }>(`SELECT userId FROM ${table} WHERE ${where}`, params)) {
      if (!this.canModify(row)) {
        throw new UserFacingError(SHARED_ROW_READ_ONLY_MESSAGE, 'errors.sharedRowReadOnly');
      }
    }
  }

  /**
   * Record the current household's members. When the set changes, pull cursors are reset so
   * a new member's older rows are fetched, and rows of members who are no longer in the
   * household are removed from this device.
   */
  setHouseholdMembers(memberIds: string[]): void {
    const userId = this.getCurrentUserId();
    if (!userId || !this.db) {
      this.householdMemberIds = [];
      return;
    }

    const others = [...new Set(memberIds.filter(id => id && id !== userId))].sort();
    const previous = this.readStateList(userId, HOUSEHOLD_STATE_KEY);
    this.householdMemberIds = others;

    if (JSON.stringify(previous) === JSON.stringify(others)) {
      return;
    }

    const statements: Array<{ sql: string; params: any[] }> = [];
    const removed = previous.filter(id => !others.includes(id));
    if (removed.length > 0) {
      const placeholders = removed.map(() => '?').join(',');
      for (const table of HOUSEHOLD_SHARED_TABLES) {
        // Only clean rows: a former member who also signs in on this device keeps unsynced edits.
        statements.push({
          sql: `DELETE FROM ${table} WHERE userId IN (${placeholders}) AND syncedAt IS NOT NULL AND (updatedAt IS NULL OR updatedAt <= syncedAt)`,
          params: removed,
        });
      }
      // Their rows are gone from this device, so their own cursors must start over.
      statements.push({ sql: `DELETE FROM sync_state WHERE userId IN (${placeholders})`, params: removed });
    }

    // New members' existing rows may be older than our cursors; pull just their rows from the start.
    const added = others.filter(id => !previous.includes(id));
    const backfill = [...new Set([...this.readStateList(userId, HOUSEHOLD_BACKFILL_KEY), ...added])]
      .filter(id => others.includes(id));
    statements.push(this.writeStateList(userId, HOUSEHOLD_BACKFILL_KEY, backfill));
    statements.push(this.writeStateList(userId, HOUSEHOLD_STATE_KEY, others));
    this.execBatch(statements).catch(error => console.error('Failed to update household membership locally', error));
    // The statements ran in that call (only saving to disk is deferred), so open lists can drop
    // former members' rows now. A member who joins needs no event: their rows arrive by sync.
    if (removed.length > 0) {
      HOUSEHOLD_SHARED_TABLES.forEach(table => this.dataEvents.emit(table as DataTable, 'sync'));
    }
  }

  /** Household members whose rows still need a full pull (joined since the last complete sync). */
  getHouseholdBackfill(userId: string): string[] {
    return this.readStateList(userId, HOUSEHOLD_BACKFILL_KEY);
  }

  /** Mark members as backfilled once every table pulled their rows successfully. */
  clearHouseholdBackfill(userId: string, done: string[]): void {
    const remaining = this.getHouseholdBackfill(userId).filter(id => !done.includes(id));
    const stmt = this.writeStateList(userId, HOUSEHOLD_BACKFILL_KEY, remaining);
    this.exec(stmt.sql, stmt.params);
  }

  /** True once this device has stored any pull cursor for the user (i.e. synced with the new protocol). */
  hasSyncCursors(userId: string): boolean {
    return this.query<{ n: number }>(
      "SELECT COUNT(*) AS n FROM sync_state WHERE userId = ? AND substr(tableName, 1, 1) <> '_'",
      [userId]
    )[0]?.n > 0;
  }

  /** When this device last finished a sync in which no table failed, or null. */
  getLastCompleteSync(userId: string): string | null {
    return this.query<{ updatedAt: string | null }>(
      'SELECT updatedAt FROM sync_state WHERE userId = ? AND tableName = ?',
      [userId, LAST_COMPLETE_SYNC_KEY]
    )[0]?.updatedAt ?? null;
  }

  setLastCompleteSync(userId: string, at: string): void {
    this.exec(
      `INSERT INTO sync_state (userId, tableName, updatedAt) VALUES (?, ?, ?)
       ON CONFLICT(userId, tableName) DO UPDATE SET updatedAt = excluded.updatedAt`,
      [userId, LAST_COMPLETE_SYNC_KEY, at]
    );
  }

  private readStateList(userId: string, key: string): string[] {
    const row = this.query<{ pullCursor: string | null }>(
      'SELECT pullCursor FROM sync_state WHERE userId = ? AND tableName = ?',
      [userId, key]
    )[0];
    try {
      return row?.pullCursor ? JSON.parse(row.pullCursor) : [];
    } catch {
      return [];
    }
  }

  private writeStateList(userId: string, key: string, ids: string[]): { sql: string; params: any[] } {
    return {
      sql: `INSERT INTO sync_state (userId, tableName, pullCursor, updatedAt) VALUES (?, ?, ?, ?)
            ON CONFLICT(userId, tableName) DO UPDATE SET pullCursor = excluded.pullCursor, updatedAt = excluded.updatedAt`,
      params: [userId, key, JSON.stringify(ids), new Date().toISOString()],
    };
  }

  /**
   * Query records for the current user (filters by userId automatically)
   * @param table Table name
   * @param whereClause Optional WHERE clause (without userId filter)
   * @param params Query parameters
   * @param includeDeleted Include soft-deleted records (default: false)
   */
  queryByUser<T = any>(
    table: string,
    whereClause: string = '',
    params: any[] = [],
    includeDeleted = false
  ): T[] {
    this.assertAllowedTable(table);
    const userId = this.getCurrentUserId();

    // If no user is logged in, return guest data (userId IS NULL).
    // Shared tables also include rows synced from the user's household members.
    const owners = userId
      ? [userId, ...(HOUSEHOLD_SHARED_TABLES.has(table) ? this.householdMemberIds : [])]
      : [];
    const userFilter = !userId
      ? `userId IS NULL`
      : owners.length === 1 ? `userId = ?` : `userId IN (${owners.map(() => '?').join(',')})`;
    // Only tables with soft deletes have an isDeleted column (nutrition tables do not).
    const hasSoftDelete = DB_TABLE_COLUMNS[table]?.includes('isDeleted') ?? false;
    const deletedFilter = includeDeleted || !hasSoftDelete ? '' : ` AND (isDeleted IS NULL OR isDeleted = 0)`;

    const where = whereClause
      ? `WHERE ${userFilter} AND ${whereClause}${deletedFilter}`
      : `WHERE ${userFilter}${deletedFilter}`;

    const sql = `SELECT * FROM ${table} ${where}`;
    const finalParams = [...owners, ...params];

    return this.query<T>(sql, finalParams);
  }

  /**
   * Get the current user's records that have local changes not yet pushed.
   * A row is dirty when it was never synced or was updated after its last sync,
   * independent of any other table's progress.
   * @param table Table name
   */
  getChangedRecords<T = any>(table: string): T[] {
    this.assertAllowedTable(table);
    const userId = this.getCurrentUserId();

    if (!userId) {
      return [];
    }

    const sql = `
      SELECT * FROM ${table}
      WHERE userId = ?
      AND (syncedAt IS NULL OR updatedAt > syncedAt)
    `;

    return this.query<T>(sql, [userId]);
  }

  /**
   * Mark pushed rows as synced, but only if they were not edited again while the push was in flight.
   * @param table Table name
   * @param rows The rows exactly as they were pushed (key columns and updatedAt are used)
   * @param syncTime ISO timestamp of the push
   */
  markRowsSynced(table: string, rows: Array<Record<string, any>>, syncTime: string): Promise<void> {
    this.assertAllowedTable(table);
    if (rows.length === 0) return Promise.resolve();

    const composite = table === 'recipe_ingredients';
    const statements = rows.map(row => composite
      ? {
          sql: `UPDATE recipe_ingredients SET syncedAt = ? WHERE recipeId = ? AND ingredientId = ? AND updatedAt IS ?`,
          params: [syncTime, row['recipeId'], row['ingredientId'], row['updatedAt'] ?? null],
        }
      : {
          sql: `UPDATE ${table} SET syncedAt = ? WHERE id = ? AND updatedAt IS ?`,
          params: [syncTime, row['id'], row['updatedAt'] ?? null],
        });

    return this.execBatch(statements);
  }

  /**
   * Read the pull cursor (last remote updated_at applied) for one table.
   */
  getSyncCursor(userId: string, table: string): string | null {
    this.assertAllowedTable(table);
    const rows = this.query<{ pullCursor: string | null }>(
      'SELECT pullCursor FROM sync_state WHERE userId = ? AND tableName = ?',
      [userId, table]
    );
    return rows[0]?.pullCursor ?? null;
  }

  /**
   * Store the pull cursor for one table. Called only after that table pulled successfully.
   */
  setSyncCursor(userId: string, table: string, cursor: string): void {
    this.assertAllowedTable(table);
    this.exec(
      `INSERT INTO sync_state (userId, tableName, pullCursor, updatedAt) VALUES (?, ?, ?, ?)
       ON CONFLICT(userId, tableName) DO UPDATE SET pullCursor = excluded.pullCursor, updatedAt = excluded.updatedAt`,
      [userId, table, cursor, new Date().toISOString()]
    );
  }

  /**
   * Remove everything stored on this device for one user (after their account is deleted).
   */
  deleteLocalUserData(userId: string): void {
    const tables = ['recipe_ingredients', 'meal_plans', 'nutrition_logs', 'nutrition_goals', 'inventory', 'recipes',
      'ingredients', 'ingredient_categories', 'voice_settings', 'voice_command_log', 'image_recognition_log',
      'user_settings', 'sync_state'];
    this.execBatch(tables.map(table => ({ sql: `DELETE FROM ${table} WHERE userId = ?`, params: [userId] })))
      .catch(error => console.error('Failed to clear local data for deleted account', error));
  }

  /**
   * Delete sync log entries older than the given ISO timestamp.
   */
  pruneSyncLog(olderThan: string): void {
    this.exec('DELETE FROM sync_log WHERE timestamp < ?', [olderThan]);
  }

  /**
   * Soft delete a record (sets isDeleted = 1)
   * @param table Table name
   * @param id Record ID
   */
  softDelete(table: string, id: string): void {
    this.assertAllowedTable(table);
    this.assertCanModify(table, 'id = ?', [id]);
    const now = new Date().toISOString();
    const sql = `
      UPDATE ${table}
      SET isDeleted = 1, updatedAt = ?, version = version + 1
      WHERE id = ?
    `;

    this.exec(sql, [now, id]);
  }

  /**
   * Hard delete a record (permanently removes from database)
   * @param table Table name
   * @param id Record ID
   */
  hardDelete(table: string, id: string): void {
    this.assertAllowedTable(table);
    this.assertCanModify(table, 'id = ?', [id]);
    const sql = `DELETE FROM ${table} WHERE id = ?`;
    this.exec(sql, [id]);
  }

  /**
   * Update userId for all existing local records (for migration when user first signs in)
   * @param userId User ID to assign
   */
  migrateLocalDataToUser(userId: string): void {
    const tables = ['ingredient_categories', 'ingredients', 'inventory', 'recipes', 'recipe_ingredients', 'meal_plans'];

    const statements = tables.flatMap(table => {
      // Update records with NULL userId to the new userId
      return [{
        sql: `UPDATE ${table} SET userId = ? WHERE userId IS NULL OR userId = ''`,
        params: [userId]
      }];
    });

    this.execBatch(statements);
    console.log(`Migrated local data to user ${userId}`);
  }

  /**
   * Give the demo ingredient an id of this account's own before it is first pushed.
   *
   * Server ids are shared by all accounts, so only the first account to push `ing-eggs` could own
   * it. Row-level security refused every other account's whole ingredient push, and kept refusing.
   * The new id is the same on each of the account's devices, so they do not add an "Eggs" each.
   * A row that was already pushed belongs to this account and keeps its id.
   * @returns true when ids changed, so open lists must reload
   */
  claimDemoIngredient(userId: string): boolean {
    const unsynced = this.query('SELECT id FROM ingredients WHERE id = ? AND userId = ? AND syncedAt IS NULL', [DEMO_INGREDIENT_ID, userId]);
    if (unsynced.length === 0) return false;

    const from = DEMO_INGREDIENT_ID;
    const to = `${DEMO_INGREDIENT_ID}-${userId}`;
    const now = new Date().toISOString();
    this.transaction(() => {
      if (this.query('SELECT id FROM ingredients WHERE id = ?', [to]).length > 0) {
        this.exec('DELETE FROM ingredients WHERE id = ?', [from]);
      } else {
        this.exec('UPDATE ingredients SET id = ? WHERE id = ?', [to, from]);
      }
      this.exec('UPDATE inventory SET ingredientId = ?, updatedAt = ? WHERE ingredientId = ? AND userId = ?', [to, now, from, userId]);
      // The ingredient is part of this table's key: a row that was already pushed has to be deleted there and added again.
      this.exec(
        `INSERT OR IGNORE INTO recipe_ingredients (recipeId, ingredientId, quantity, unit, userId, version, isDeleted, createdAt, updatedAt)
         SELECT recipeId, ?, quantity, unit, userId, 1, isDeleted, createdAt, ? FROM recipe_ingredients WHERE ingredientId = ? AND userId = ?`,
        [to, now, from, userId]
      );
      this.exec('DELETE FROM recipe_ingredients WHERE ingredientId = ? AND userId = ? AND syncedAt IS NULL', [from, userId]);
      this.exec('UPDATE recipe_ingredients SET isDeleted = 1, updatedAt = ? WHERE ingredientId = ? AND userId = ?', [now, from, userId]);
      // A housemate's own `ing-eggs` was skipped as a conflict with this row: read the table again from the start.
      this.exec("UPDATE sync_state SET pullCursor = ? WHERE userId = ? AND tableName = 'ingredients'", [new Date(0).toISOString(), userId]);
    });
    return true;
  }

  private assertAllowedTable(table: string): void {
    if (!ALLOWED_TABLES.has(table)) {
      throw new Error(`Invalid database table: ${table}`);
    }
  }

  private assertAllowedColumn(table: string, column: string): void {
    this.assertAllowedTable(table);
    if (!DB_TABLE_COLUMNS[table].includes(column)) {
      throw new Error(`Invalid database column: ${table}.${column}`);
    }
  }

  private assertAllowedColumns(table: string, columns: string[]): void {
    this.assertAllowedTable(table);
    if (columns.length === 0 || new Set(columns).size !== columns.length) {
      throw new Error(`Invalid database columns for table: ${table}`);
    }
    columns.forEach(column => this.assertAllowedColumn(table, column));
  }

  /**
   * Get sync statistics for monitoring
   */
  getSyncStats(): {
    unsyncedCount: number;
    lastSyncTime: string | null;
    tables: Record<string, { total: number; unsynced: number; deleted: number }>;
  } {
    const userId = this.getCurrentUserId();

    if (!userId) {
      return {
        unsyncedCount: 0,
        lastSyncTime: null,
        tables: {}
      };
    }

    const tables = ['ingredient_categories', 'ingredients', 'inventory', 'recipes', 'meal_plans'];
    const stats: Record<string, { total: number; unsynced: number; deleted: number }> = {};
    let totalUnsynced = 0;

    for (const table of tables) {
      const total = this.query<any>(
        `SELECT COUNT(*) as count FROM ${table} WHERE userId = ? AND (isDeleted IS NULL OR isDeleted = 0)`,
        [userId]
      )[0]?.count || 0;

      // A recipe also waits while one of its ingredient lines does: the lines are pushed separately,
      // so the recipe can arrive without them.
      const orLines = table === 'recipes'
        ? ` OR EXISTS (SELECT 1 FROM recipe_ingredients l WHERE l.recipeId = recipes.id AND l.userId = recipes.userId
              AND (l.syncedAt IS NULL OR l.updatedAt > l.syncedAt))`
        : '';
      const unsynced = this.query<any>(
        `SELECT COUNT(*) as count FROM ${table} WHERE userId = ? AND (syncedAt IS NULL OR updatedAt > syncedAt${orLines})`,
        [userId]
      )[0]?.count || 0;

      const deleted = this.query<any>(
        `SELECT COUNT(*) as count FROM ${table} WHERE userId = ? AND isDeleted = 1`,
        [userId]
      )[0]?.count || 0;

      stats[table] = { total, unsynced, deleted };
      totalUnsynced += unsynced;
    }

    // Get last sync time from most recent syncedAt
    const lastSyncResult = this.query<any>(
      `SELECT MAX(syncedAt) as lastSync FROM (
        SELECT syncedAt FROM ingredient_categories WHERE userId = ? AND syncedAt IS NOT NULL
        UNION ALL
        SELECT syncedAt FROM ingredients WHERE userId = ? AND syncedAt IS NOT NULL
        UNION ALL
        SELECT syncedAt FROM inventory WHERE userId = ? AND syncedAt IS NOT NULL
        UNION ALL
        SELECT syncedAt FROM recipes WHERE userId = ? AND syncedAt IS NOT NULL
        UNION ALL
        SELECT syncedAt FROM meal_plans WHERE userId = ? AND syncedAt IS NOT NULL
      )`,
      [userId, userId, userId, userId, userId]
    );

    return {
      unsyncedCount: totalUnsynced,
      lastSyncTime: lastSyncResult[0]?.lastSync || null,
      tables: stats
    };
  }

  /**
   * Log sync operation for debugging
   */
  logSync(tableName: string, operation: 'push' | 'pull' | 'conflict', recordId: string, success: boolean, errorMessage?: string): void {
    const id = `sync-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
    const timestamp = new Date().toISOString();

    const sql = `
      INSERT INTO sync_log (id, tableName, operation, recordId, timestamp, success, errorMessage)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    this.exec(sql, [id, tableName, operation, recordId, timestamp, success ? 1 : 0, errorMessage || null]);
  }
}

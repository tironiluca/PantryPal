import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { toLocalDateString } from '../utils/expiry';
import { DataEventsService, DataTable } from './data-events.service';
import {
  DB_TABLE_COLUMNS,
  DEMO_INGREDIENT_ID,
  DbService,
  SAMPLE_PREFIX as PREFIX,
} from './db.service';

type Value = string | number | null;

const INGREDIENTS = ['milk', 'eggs', 'tomatoes', 'pasta', 'cheese', 'oil', 'rice'] as const;
type Ingredient = (typeof INGREDIENTS)[number];

/** Something about to expire, something running low and something plain, so each screen has a point to make. */
const INVENTORY: ReadonlyArray<{
  of: Ingredient;
  quantity: number;
  unit: string;
  location: string;
  minRestock?: number;
  expiresIn?: number;
}> = [
  { of: 'tomatoes', quantity: 4, unit: 'pcs', location: 'fridge', expiresIn: 2 },
  { of: 'milk', quantity: 1, unit: 'l', location: 'fridge', expiresIn: 4 },
  { of: 'eggs', quantity: 6, unit: 'pcs', location: 'fridge', expiresIn: 12 },
  { of: 'cheese', quantity: 150, unit: 'g', location: 'fridge', expiresIn: 20 },
  { of: 'pasta', quantity: 500, unit: 'g', location: 'pantry' },
  { of: 'oil', quantity: 250, unit: 'ml', location: 'pantry', minRestock: 500 },
  { of: 'rice', quantity: 1, unit: 'kg', location: 'pantry' },
];

const RECIPES: ReadonlyArray<{
  key: string;
  servings: number;
  prepTime: number;
  cookTime: number;
  steps: number;
  lines: ReadonlyArray<[Ingredient, number, string]>;
  /** The meal it is planned for: days from today, and which one. */
  planned: { inDays: number; mealType: string };
}> = [
  {
    key: 'tomatoPasta',
    servings: 2,
    prepTime: 10,
    cookTime: 15,
    steps: 3,
    lines: [
      ['pasta', 200, 'g'],
      ['tomatoes', 3, 'pcs'],
      ['oil', 20, 'ml'],
      ['cheese', 40, 'g'],
    ],
    planned: { inDays: 0, mealType: 'dinner' },
  },
  {
    key: 'omelette',
    servings: 1,
    prepTime: 5,
    cookTime: 5,
    steps: 3,
    lines: [
      ['eggs', 3, 'pcs'],
      ['milk', 50, 'ml'],
      ['cheese', 30, 'g'],
    ],
    planned: { inDays: 1, mealType: 'lunch' },
  },
];

/**
 * A small pantry a new user can add to look around, and take out again (F6).
 *
 * Its ids are made from the account's own id. Server ids are shared by all accounts, so a fixed id
 * could be pushed by one account only (that was the `ing-eggs` bug), and with one id per account a
 * second device adds the same rows instead of a second copy.
 */
@Injectable({ providedIn: 'root' })
export class SampleDataService {
  private db = inject(DbService);
  private dataEvents = inject(DataEventsService);
  private transloco = inject(TranslocoService);

  /** True when the user can see no ingredient, item or recipe but the demo "Eggs" older versions added. */
  isNewAccount(): boolean {
    return (
      this.db.queryByUser('inventory').length === 0 &&
      this.db.queryByUser('recipes').length === 0 &&
      this.db
        .queryByUser<{ id: string }>('ingredients')
        .every(i => i.id.startsWith(DEMO_INGREDIENT_ID))
    );
  }

  /** True while there are sample rows that remove() would take out. */
  hasSamples(): boolean {
    return Object.values(this.removable()).some(ids => ids.length > 0);
  }

  /** Adds the samples in the current language, or brings them back after they were removed. */
  add(): void {
    const userId = this.requireUser();
    const id = (key: string) => `${PREFIX}${key}-${userId}`;
    const text = (key: string) => this.transloco.translate(`sample.${key}`);

    this.db.transaction(() => {
      for (const key of INGREDIENTS) {
        this.upsert('ingredients', userId, {
          id: id(key),
          name: text(key),
          defaultShelfLifeDays: 7,
          notifyStartDays: 3,
          notifyRepeatDays: 1,
        });
      }
      for (const item of INVENTORY) {
        this.upsert('inventory', userId, {
          id: id(`item-${item.of}`),
          ingredientId: id(item.of),
          quantity: item.quantity,
          unit: item.unit,
          minRestock: item.minRestock ?? 0,
          expiry: item.expiresIn === undefined ? null : localDay(item.expiresIn),
          location: item.location,
        });
      }
      for (const recipe of RECIPES) {
        const steps = Array.from({ length: recipe.steps }, (_, i) =>
          text(`${recipe.key}.step${i + 1}`)
        );
        this.upsert('recipes', userId, {
          id: id(recipe.key),
          name: text(`${recipe.key}.name`),
          steps: JSON.stringify(steps),
          servings: recipe.servings,
          prepTime: recipe.prepTime,
          cookTime: recipe.cookTime,
        });
        for (const [key, quantity, unit] of recipe.lines) {
          this.upsert('recipe_ingredients', userId, {
            recipeId: id(recipe.key),
            ingredientId: id(key),
            quantity,
            unit,
          });
        }
        this.upsert('meal_plans', userId, {
          id: id(`meal-${recipe.key}`),
          date: localDay(recipe.planned.inDays),
          mealType: recipe.planned.mealType,
          recipeId: id(recipe.key),
          servings: recipe.servings,
          completed: 0,
        });
      }
    });
    this.announce('create');
  }

  /** Takes the samples out. One that the user's own items, recipes or meals use stays, so those keep working. */
  remove(): void {
    this.requireUser();
    const removable = this.removable();
    this.db.transaction(() => {
      const now = new Date().toISOString();
      removable.recipes.forEach(id => this.db.clearRecipeIngredients(id, now));
      for (const table of ['meal_plans', 'inventory', 'recipes', 'ingredients'] as const) {
        removable[table].forEach(id => this.db.softDelete(table, id));
      }
    });
    this.announce('delete');
  }

  private removable(): Record<'meal_plans' | 'inventory' | 'recipes' | 'ingredients', string[]> {
    const userId = this.db.getCurrentUserId();
    if (!userId) return { meal_plans: [], inventory: [], recipes: [], ingredients: [] };

    const samples = (table: string, unless = '', params: string[] = []) =>
      this.db
        .query<{ id: string }>(
          `SELECT s.id FROM ${table} s
           WHERE s.userId = ? AND s.id LIKE '${PREFIX}%' AND COALESCE(s.isDeleted, 0) = 0 ${unless}`,
          [userId, ...params]
        )
        .map(row => row.id);

    const own = (alias: string) =>
      `COALESCE(${alias}.isDeleted, 0) = 0 AND ${alias}.id NOT LIKE '${PREFIX}%'`;
    const recipes = samples(
      'recipes',
      `AND NOT EXISTS (SELECT 1 FROM meal_plans m WHERE m.recipeId = s.id AND ${own('m')})`
    );
    return {
      meal_plans: samples('meal_plans'),
      inventory: samples('inventory'),
      recipes,
      ingredients: samples(
        'ingredients',
        // A sample recipe that stays still needs its ingredients, as does any recipe of the user's own.
        `AND NOT EXISTS (SELECT 1 FROM inventory i WHERE i.ingredientId = s.id AND ${own('i')})
         AND NOT EXISTS (
           SELECT 1 FROM recipe_ingredients l
           WHERE l.ingredientId = s.id AND COALESCE(l.isDeleted, 0) = 0
             AND l.recipeId NOT IN (${recipes.map(() => '?').join(', ')})
         )`,
        recipes
      ),
    };
  }

  /** Insert a row of the user's own, or bring it back as new when it was removed before. */
  private upsert(table: DataTable, userId: string, row: Record<string, Value>): void {
    const now = new Date().toISOString();
    const full: Record<string, Value> = {
      ...row,
      userId,
      version: 1,
      isDeleted: 0,
      createdAt: now,
      updatedAt: now,
    };
    const columns = Object.keys(full).filter(column => DB_TABLE_COLUMNS[table].includes(column));
    const key = table === 'recipe_ingredients' ? 'recipeId, ingredientId' : 'id';
    const updates = columns.filter(
      c => !key.split(', ').includes(c) && c !== 'version' && c !== 'createdAt'
    );
    this.db.exec(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
       ON CONFLICT(${key}) DO UPDATE SET ${updates.map(c => `${c} = excluded.${c}`).join(', ')}, version = version + 1`,
      columns.map(column => full[column])
    );
  }

  private announce(kind: 'create' | 'delete'): void {
    (['ingredients', 'inventory', 'recipes', 'recipe_ingredients', 'meal_plans'] as const).forEach(
      table => this.dataEvents.emit(table, kind)
    );
  }

  private requireUser(): string {
    const userId = this.db.getCurrentUserId();
    if (!userId) throw new Error('Sample data needs a signed-in user');
    return userId;
  }
}

/** The date `offset` days from today, as the date fields store it. */
function localDay(offset: number): string {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  return toLocalDateString(day);
}

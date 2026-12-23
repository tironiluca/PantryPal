import { Injectable, inject } from '@angular/core';
import { DbService, SHARED_ROW_READ_ONLY_MESSAGE } from './db.service';
import { UserFacingError } from './error-handler.service';
import { AuthService } from './auth.service';
import { UnitConverterService } from './unit-converter.service';
import { timesToCook } from '../utils/servings';

export interface MealPlan {
  id: string;
  userId: string;
  date: string; // ISO date string (YYYY-MM-DD)
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  recipeId: string;
  /** How many people it feeds, not how often the recipe is cooked: see `timesToCook`. */
  servings: number;
  notes?: string;
  completed: boolean;
  // Sync metadata
  syncedAt?: string;
  version: number;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MealPlanWithRecipe extends MealPlan {
  recipeName?: string;
  recipeSteps?: string;
  /** How many servings the recipe makes, when it says. */
  recipeServings?: number | null;
}

export interface ShoppingListItem {
  ingredientId: string;
  ingredientName: string;
  /** 0 when the recipes only ask for some "to taste". */
  totalQuantity: number;
  unit: string;
  inventoryQuantity: number;
  needed: number;
  mealPlans: string[]; // Recipe names that need this ingredient
}

/** Something "to taste" has no amount to be short of: it is missing when there is none at all. */
export function isToBuy(item: ShoppingListItem): boolean {
  return item.needed > 0 || (item.totalQuantity === 0 && item.inventoryQuantity === 0);
}

@Injectable({
  providedIn: 'root',
})
export class MealPlanService {
  private db = inject(DbService);
  private auth = inject(AuthService);
  private units = inject(UnitConverterService);

  /**
   * Get meal plan for a specific date
   */
  getPlanForDate(date: string): MealPlanWithRecipe[] {
    const plans = this.db.queryByUser<MealPlan>('meal_plans', 'date = ?', [date]);
    return this.enrichWithRecipeData(plans);
  }

  /**
   * Get meal plans for a date range
   */
  getPlanForDateRange(startDate: string, endDate: string): MealPlanWithRecipe[] {
    const plans = this.db.queryByUser<MealPlan>(
      'meal_plans',
      'date >= ? AND date <= ?',
      [startDate, endDate]
    );
    return this.enrichWithRecipeData(plans);
  }

  /**
   * Get meal plans for a specific week (7 days starting from the given date)
   */
  getPlanForWeek(startDate: Date): MealPlanWithRecipe[] {
    const start = this.formatDate(startDate);
    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + 6);
    const end = this.formatDate(endDate);

    return this.getPlanForDateRange(start, end);
  }

  /**
   * Add a meal to the plan
   */
  addMeal(
    date: string,
    mealType: MealPlan['mealType'],
    recipeId: string,
    servings: number = 1,
    notes?: string
  ): MealPlan {
    const userId = this.auth.getCurrentUserId();

    if (!userId) {
      throw new Error('User must be authenticated to add meal plans');
    }

    const now = new Date().toISOString();
    const id = `meal-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;

    const mealPlan: MealPlan = {
      id,
      userId,
      date,
      mealType,
      recipeId,
      servings,
      notes: notes || '',
      completed: false,
      version: 1,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    };

    this.db.exec(
      `INSERT INTO meal_plans (id, userId, date, mealType, recipeId, servings, notes, completed, version, isDeleted, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        mealPlan.id,
        mealPlan.userId,
        mealPlan.date,
        mealPlan.mealType,
        mealPlan.recipeId,
        mealPlan.servings,
        mealPlan.notes || null,
        mealPlan.completed ? 1 : 0,
        mealPlan.version,
        mealPlan.isDeleted ? 1 : 0,
        mealPlan.createdAt,
        mealPlan.updatedAt,
      ]
    );

    return mealPlan;
  }

  /**
   * Update a meal plan
   */
  updateMeal(
    id: string,
    updates: Partial<Pick<MealPlan, 'date' | 'mealType' | 'recipeId' | 'servings' | 'notes' | 'completed'>>
  ): void {
    // Include userId to prevent updating another user's meal plan (BUG-14)
    const userId = this.db.getCurrentUserId();
    const existing = this.db.getMealPlan(id);

    if (!existing) {
      throw new Error(`Meal plan ${id} not found`);
    }
    if (!this.db.canModify(existing)) {
      throw new UserFacingError(SHARED_ROW_READ_ONLY_MESSAGE, 'errors.sharedRowReadOnly');
    }

    const now = new Date().toISOString();
    const setClauses: string[] = [];
    const params: any[] = [];

    if (updates.date !== undefined) {
      setClauses.push('date = ?');
      params.push(updates.date);
    }
    if (updates.mealType !== undefined) {
      setClauses.push('mealType = ?');
      params.push(updates.mealType);
    }
    if (updates.recipeId !== undefined) {
      setClauses.push('recipeId = ?');
      params.push(updates.recipeId);
    }
    if (updates.servings !== undefined) {
      setClauses.push('servings = ?');
      params.push(updates.servings);
    }
    if (updates.notes !== undefined) {
      setClauses.push('notes = ?');
      params.push(updates.notes);
    }
    if (updates.completed !== undefined) {
      setClauses.push('completed = ?');
      params.push(updates.completed ? 1 : 0);
    }

    if (setClauses.length === 0) {
      return; // No updates
    }

    // Always update version and updatedAt
    setClauses.push('updatedAt = ?', 'version = version + 1');
    params.push(now, id);

    const sql = `UPDATE meal_plans SET ${setClauses.join(', ')} WHERE id = ?`;
    this.db.exec(sql, params);
  }

  /**
   * Remove a meal from the plan (soft delete)
   */
  removeMeal(id: string): void {
    this.db.softDelete('meal_plans', id);
  }

  /**
   * Mark a meal as completed
   */
  markAsCompleted(id: string, completed: boolean = true): void {
    this.updateMeal(id, { completed });
  }

  /**
   * What the planned meals in a period need, and how much of it is there. Each recipe is scaled to
   * the people its meal feeds. Meals already cooked need nothing any more. Amounts are added up and
   * compared across units; an ingredient that recipes ask for in units that cannot be compared, such
   * as pieces and grams, gets a line for each.
   */
  getShoppingListForPeriod(startDate: string, endDate: string): ShoppingListItem[] {
    const lines = new Map<string, ShoppingListItem[]>();

    for (const plan of this.getPlanForDateRange(startDate, endDate).filter(plan => !plan.completed)) {
      const times = timesToCook(plan.servings, plan.recipeServings);
      for (const ri of this.db.getRecipeIngredients(plan.recipeId)) {
        const ofIngredient = lines.get(ri.ingredientId) ?? [];
        lines.set(ri.ingredientId, ofIngredient);

        // "To taste" goes with whatever amount another recipe asks for.
        let line = ofIngredient.find(
          ({ totalQuantity, unit }) =>
            totalQuantity === 0 || !ri.quantity || this.units.between(1, ri.unit, unit) !== null
        );
        if (line?.totalQuantity === 0) line.unit = ri.unit;
        if (!line) {
          line = {
            ingredientId: ri.ingredientId,
            ingredientName: this.db.getIngredientsByIds([ri.ingredientId])[0]?.name || 'Unknown',
            totalQuantity: 0,
            unit: ri.unit,
            inventoryQuantity: 0,
            needed: 0,
            mealPlans: [],
          };
          ofIngredient.push(line);
        }
        line.totalQuantity += this.units.between(ri.quantity * times, ri.unit, line.unit) ?? 0;
        const recipeName = plan.recipeName || 'Unknown Recipe';
        if (!line.mealPlans.includes(recipeName)) line.mealPlans.push(recipeName);
      }
    }

    return [...lines].flatMap(([ingredientId, ofIngredient]) => {
      const { inventory } = this.db.getIngredientInventory(ingredientId);
      return ofIngredient.map(line => {
        // Without an amount any unit will do, so show what is there in its own.
        const some = line.totalQuantity === 0 && inventory.find(item => item.quantity > 0);
        if (some) line.unit = some.unit;
        const there = inventory.reduce((sum, item) => sum + (this.units.between(item.quantity, item.unit, line.unit) ?? 0), 0);
        const missing = line.totalQuantity - there;
        // Conversions leave tiny remainders: those are not worth a trip to the shop.
        return { ...line, inventoryQuantity: there, needed: missing > line.totalQuantity * 1e-6 ? missing : 0 };
      });
    });
  }

  /**
   * Get all meal plans grouped by date
   */
  getPlansGroupedByDate(startDate: string, endDate: string): Map<string, MealPlanWithRecipe[]> {
    const plans = this.getPlanForDateRange(startDate, endDate);
    const grouped = new Map<string, MealPlanWithRecipe[]>();

    for (const plan of plans) {
      if (!grouped.has(plan.date)) {
        grouped.set(plan.date, []);
      }
      grouped.get(plan.date)!.push(plan);
    }

    return grouped;
  }

  /**
   * Enrich meal plans with recipe data
   */
  private enrichWithRecipeData(plans: MealPlan[]): MealPlanWithRecipe[] {
    return plans.map(plan => {
      const recipe = this.db.getRecipe(plan.recipeId);
      return {
        ...plan,
        recipeName: recipe?.name,
        recipeSteps: recipe?.steps,
        recipeServings: recipe?.servings,
      };
    });
  }

  /**
   * Format Date object to YYYY-MM-DD string
   */
  private formatDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
}

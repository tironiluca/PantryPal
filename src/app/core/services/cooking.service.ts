import { Injectable, inject } from '@angular/core';
import { CookLine, canCook, planCooking } from '../utils/cook-plan';
import { DataEventsService } from './data-events.service';
import { DbService } from './db.service';
import { MealPlanService } from './meal-plan.service';
import { EatenMeal, NutritionService } from './nutrition.service';
import { UnitConverterService } from './unit-converter.service';

/** Cooking a recipe, with what it takes from the inventory (F10). The rules are in cook-plan.ts. */
@Injectable({ providedIn: 'root' })
export class CookingService {
  private db = inject(DbService);
  private units = inject(UnitConverterService);
  private mealPlans = inject(MealPlanService);
  private nutrition = inject(NutritionService);
  private dataEvents = inject(DataEventsService);

  /** What cooking the recipe `times` times would take. Changes nothing. */
  plan(recipeId: string, times = 1): CookLine[] {
    return planCooking(
      this.db.getRecipeIngredients(recipeId),
      ingredientId =>
        this.db
          .getInventoryForIngredient(ingredientId)
          .map(item => ({ ...item, mine: this.db.canModify(item) })),
      times,
      (quantity, from, to) => this.units.between(quantity, from, to)
    );
  }

  canCook(recipeId: string): boolean {
    return canCook(this.plan(recipeId));
  }

  /**
   * Take the ingredients out of the user's own items, mark the planned meal complete when there is
   * one, and log what was eaten when that is given: all or nothing. Planned again here, because a
   * sync may have changed the stock since the preview.
   * @returns the lines that were not taken in full
   */
  cook(recipeId: string, times: number, mealId?: string, eaten?: EatenMeal): CookLine[] {
    const lines = this.db.transaction(() => {
      const plan = this.plan(recipeId, times);
      const now = new Date().toISOString();
      for (const { id, left } of plan.flatMap(line => line.takes))
        this.db.setInventoryQuantity(id, left, now);
      this.record(mealId, eaten);
      return plan;
    });
    this.dataEvents.emit('inventory', 'update');
    this.announce(mealId, eaten);
    return lines.filter(line => line.status !== 'enough' && line.status !== 'free');
  }

  /** The same, without touching the inventory. */
  finish(mealId?: string, eaten?: EatenMeal): void {
    this.db.transaction(() => this.record(mealId, eaten));
    this.announce(mealId, eaten);
  }

  private record(mealId?: string, eaten?: EatenMeal): void {
    if (mealId) this.mealPlans.markAsCompleted(mealId);
    if (eaten) this.nutrition.logMeal(eaten);
  }

  /** After the transaction: a listener may write, and must not see what is rolled back. */
  private announce(mealId?: string, eaten?: EatenMeal): void {
    if (mealId) this.dataEvents.emit('meal_plans', 'update', mealId);
    if (eaten) this.dataEvents.emit('nutrition_logs', 'create');
  }
}

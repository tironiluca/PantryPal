import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DbService } from './db.service';
import { ProductsService } from './products.service';
import { AuthService } from './auth.service';
import { UnitConverterService, Unit } from './unit-converter.service';
import { DataEventsService } from './data-events.service';
import { MealType } from '../utils/meal-type';
import { timesToCook } from '../utils/servings';

export interface NutritionData {
  energyKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG?: number;
  sugarG?: number;
  sodiumMg?: number;
}

export interface NutritionGoals {
  userId: string;
  dailyKcalGoal: number;
  proteinGoal: number;
  carbsGoal: number;
  fatGoal: number;
  fiberGoal?: number;
  sugarGoal?: number;
  sodiumGoal?: number;
  trackFiber?: boolean;
  trackSugar?: boolean;
  trackSodium?: boolean;
  goalType?: 'weight_loss' | 'muscle_gain' | 'maintenance' | 'custom';
}

export interface NutritionLog {
  id: string;
  userId: string;
  date: string;
  recipeId?: string;
  mealType: MealType;
  servings: number;
  totalKcal: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  totalFiber?: number;
  totalSugar?: number;
  totalSodium?: number;
  notes?: string;
  createdAt: string;
}

/** A log entry with the name of its recipe, or null when that is gone. */
export type NutritionEntry = NutritionLog & { recipeName: string | null };

/** What one person ate of a recipe. */
export interface EatenMeal {
  /** `YYYY-MM-DD`, local. */
  date: string;
  mealType: MealType;
  recipeId: string;
  servings: number;
  /** The planned meal this was. */
  mealPlanId?: string;
}

export interface ServingNutrition {
  /** Null when none of the ingredients could be counted. */
  perServing: NutritionData | null;
  /** Ingredients left out: without nutrition data, or in pieces, which have no weight. */
  uncounted: string[];
}

export interface DailyNutritionSummary {
  date: string;
  totalKcal: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  totalFiber: number;
  totalSugar: number;
  totalSodium: number;
  goals?: NutritionGoals;
  percentKcal?: number;
  percentProtein?: number;
  percentCarbs?: number;
  percentFat?: number;
}

export interface WeeklyNutritionReport {
  startDate: string;
  endDate: string;
  dailySummaries: DailyNutritionSummary[];
  avgKcal: number;
  avgProtein: number;
  avgCarbs: number;
  avgFat: number;
  daysTracked: number;
  goalAdherencePercent: number;
}

/** The table has no column for the planned meal, so the entry's id says which one it is. */
export const plannedMealLogId = (mealPlanId: string) => `meal-${mealPlanId}`;

function scaleNutrition(nutrition: NutritionData, times: number): NutritionData {
  return Object.fromEntries(
    Object.entries(nutrition).map(([key, value]) => [key, (value ?? 0) * times])
  ) as unknown as NutritionData;
}

@Injectable({
  providedIn: 'root',
})
export class NutritionService {
  private db = inject(DbService);
  private products = inject(ProductsService);
  private auth = inject(AuthService);
  private unitConverter = inject(UnitConverterService);
  private dataEvents = inject(DataEventsService);

  async getNutritionByBarcode(barcode: string): Promise<NutritionData | null> {
    try {
      const response = await firstValueFrom(this.products.byBarcode(barcode));
      if (!response || response.status !== 1 || !response.product || !response.product.nutriments) {
        return null;
      }
      return this.extractNutritionFromProduct(response.product);
    } catch (error) {
      console.error('Failed to fetch nutrition data:', error);
      return null;
    }
  }

  async getNutritionByName(name: string): Promise<NutritionData[] | null> {
    try {
      const response = await firstValueFrom(this.products.searchByName(name));
      if (!response?.products?.length) return null;

      return response.products
        .filter((p: any) => p.nutriments)
        .map((p: any) => ({
          ...this.extractNutritionFromProduct(p),
          productName: p.product_name || p.generic_name || name,
        }));
    } catch (error) {
      console.error('Failed to search nutrition data:', error);
      return null;
    }
  }

  private extractNutritionFromProduct(product: any): NutritionData {
    const nutriments = product.nutriments || {};
    return {
      energyKcal: nutriments['energy-kcal_100g'] || nutriments['energy-kcal'] || 0,
      proteinG: nutriments.proteins_100g || nutriments.proteins || 0,
      carbsG: nutriments.carbohydrates_100g || nutriments.carbohydrates || 0,
      fatG: nutriments.fat_100g || nutriments.fat || 0,
      fiberG: nutriments.fiber_100g || nutriments.fiber,
      sugarG: nutriments.sugars_100g || nutriments.sugars,
      sodiumMg: (nutriments.sodium_100g || nutriments.sodium || 0) * 1000,
    };
  }

  updateIngredientNutrition(ingredientId: string, nutrition: NutritionData): void {
    this.db.assertRowEditable('ingredients', ingredientId);
    const now = new Date().toISOString();
    this.db.exec(
      `UPDATE ingredients
       SET nutritionData = ?, energyKcal = ?, proteinG = ?, carbsG = ?, fatG = ?,
           fiberG = ?, sugarG = ?, sodiumMg = ?, updatedAt = ?, version = version + 1
       WHERE id = ?`,
      [
        JSON.stringify(nutrition),
        nutrition.energyKcal,
        nutrition.proteinG,
        nutrition.carbsG,
        nutrition.fatG,
        nutrition.fiberG || null,
        nutrition.sugarG || null,
        nutrition.sodiumMg || null,
        now,
        ingredientId,
      ]
    );
  }

  /**
   * Convert an ingredient quantity to grams using UnitConverterService.
   * Volume units are treated as mL (water density approx: 1ml ≈ 1g) for nutrition purposes.
   * Returns null for units that cannot be meaningfully converted (e.g. 'pcs').
   */
  private toGrams(quantity: number, unit: string): number | null {
    const u = (unit ?? 'g').toLowerCase() as Unit;
    const unitType = this.unitConverter.getUnitType(u);
    if (unitType === 'weight') {
      return this.unitConverter.convert(quantity, u, 'g');
    }
    if (unitType === 'volume') {
      // Water density approximation: 1 ml ≈ 1 g — acceptable for typical recipe nutrition estimates
      const ml = this.unitConverter.convert(quantity, u, 'ml');
      return ml;
    }
    return null; // 'pcs' or unknown unit — skip
  }

  getRecipeNutrition(recipeId: string): NutritionData | null {
    const ingredients = this.db.getRecipeNutritionIngredients(recipeId);

    if (ingredients.length === 0) return null;

    let totalKcal = 0, totalProtein = 0, totalCarbs = 0, totalFat = 0;
    let totalFiber = 0, totalSugar = 0, totalSodium = 0;

    for (const ing of ingredients) {
      const grams = this.toGrams(ing.quantity, ing.unit);
      if (grams === null) continue; // unit not convertible (e.g. 'pcs') — skip
      const scaleFactor = grams / 100;
      totalKcal += (ing.energyKcal || 0) * scaleFactor;
      totalProtein += (ing.proteinG || 0) * scaleFactor;
      totalCarbs += (ing.carbsG || 0) * scaleFactor;
      totalFat += (ing.fatG || 0) * scaleFactor;
      totalFiber += (ing.fiberG || 0) * scaleFactor;
      totalSugar += (ing.sugarG || 0) * scaleFactor;
      totalSodium += (ing.sodiumMg || 0) * scaleFactor;
    }

    return {
      energyKcal: Math.round(totalKcal),
      proteinG: Math.round(totalProtein * 10) / 10,
      carbsG: Math.round(totalCarbs * 10) / 10,
      fatG: Math.round(totalFat * 10) / 10,
      fiberG: Math.round(totalFiber * 10) / 10,
      sugarG: Math.round(totalSugar * 10) / 10,
      sodiumMg: Math.round(totalSodium),
    };
  }

  /** What one serving holds. A recipe that does not say how many it makes counts as one. */
  servingNutrition(recipeId: string): ServingNutrition {
    // "To taste" has no amount to count.
    const asked = this.db.getRecipeNutritionIngredients(recipeId).filter(ing => ing.quantity > 0);
    const uncounted = asked.filter(ing => ing.energyKcal == null || this.toGrams(ing.quantity, ing.unit) === null);
    const whole = uncounted.length < asked.length ? this.getRecipeNutrition(recipeId) : null;
    const share = timesToCook(1, this.db.getRecipe(recipeId)?.servings);
    return {
      perServing: whole && scaleNutrition(whole, share),
      uncounted: uncounted.map(ing => ing.name ?? ing.ingredientId),
    };
  }

  /**
   * Write what was eaten in the log. A planned meal has one entry: a second one replaces the first.
   * The caller emits the `nutrition_logs` event, once its transaction is done: see CookingService.
   */
  logMeal(meal: EatenMeal): string {
    const userId = this.auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated to log meals');

    const { perServing } = this.servingNutrition(meal.recipeId);
    if (!perServing) throw new Error('Could not calculate nutrition for this recipe');
    const eaten = scaleNutrition(perServing, meal.servings);

    const id = meal.mealPlanId
      ? plannedMealLogId(meal.mealPlanId)
      : `log-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;

    this.db.exec(
      `INSERT OR REPLACE INTO nutrition_logs (id, userId, date, recipeId, mealType, servings, totalKcal, totalProtein, totalCarbs, totalFat, totalFiber, totalSugar, totalSodium, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, userId, meal.date, meal.recipeId, meal.mealType, meal.servings,
        eaten.energyKcal, eaten.proteinG, eaten.carbsG, eaten.fatG,
        eaten.fiberG ?? 0, eaten.sugarG ?? 0, eaten.sodiumMg ?? 0,
        new Date().toISOString(),
      ]
    );
    return id;
  }

  /** Remove the entry of a planned meal. @returns whether there was one */
  unlogMeal(mealPlanId: string): boolean {
    const id = plannedMealLogId(mealPlanId);
    if (this.db.queryByUser('nutrition_logs', 'id = ?', [id]).length === 0) return false;
    this.deleteLog(id);
    return true;
  }

  /** What was logged on a day, in the order it was logged. */
  entries(date: string): NutritionEntry[] {
    return (this.db.getNutritionLogs(date) as NutritionLog[])
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(log => ({
        ...log,
        // A deleted recipe still has its name.
        recipeName: this.db.queryByUser<{ name: string }>('recipes', 'id = ?', [log.recipeId], true)[0]?.name ?? null,
      }));
  }

  getDailyNutrition(date: string): DailyNutritionSummary {
    const userId = this.auth.getCurrentUserId();
    if (!userId) return this.getEmptySummary(date);

    const logs = this.db.getNutritionLogs(date) as NutritionLog[];

    const summary: DailyNutritionSummary = {
      date,
      totalKcal: 0, totalProtein: 0, totalCarbs: 0, totalFat: 0,
      totalFiber: 0, totalSugar: 0, totalSodium: 0,
    };

    for (const log of logs) {
      summary.totalKcal += log.totalKcal || 0;
      summary.totalProtein += log.totalProtein || 0;
      summary.totalCarbs += log.totalCarbs || 0;
      summary.totalFat += log.totalFat || 0;
      summary.totalFiber += log.totalFiber || 0;
      summary.totalSugar += log.totalSugar || 0;
      summary.totalSodium += log.totalSodium || 0;
    }

    const goals = this.getGoals();
    if (goals) {
      summary.goals = goals;
      summary.percentKcal = goals.dailyKcalGoal > 0 ? (summary.totalKcal / goals.dailyKcalGoal) * 100 : 0;
      summary.percentProtein = goals.proteinGoal > 0 ? (summary.totalProtein / goals.proteinGoal) * 100 : 0;
      summary.percentCarbs = goals.carbsGoal > 0 ? (summary.totalCarbs / goals.carbsGoal) * 100 : 0;
      summary.percentFat = goals.fatGoal > 0 ? (summary.totalFat / goals.fatGoal) * 100 : 0;
    }

    return summary;
  }

  getWeeklySummary(startDate: string): WeeklyNutritionReport {
    // A bare date is midnight UTC to Date(), which is the day before west of Greenwich.
    const start = new Date(`${startDate}T00:00`);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    const endDate = this.formatDate(end);

    const dailySummaries: DailyNutritionSummary[] = [];
    const current = new Date(start);

    for (let i = 0; i < 7; i++) {
      dailySummaries.push(this.getDailyNutrition(this.formatDate(current)));
      current.setDate(current.getDate() + 1);
    }

    const tracked = dailySummaries.filter(d => d.totalKcal > 0);
    const daysTracked = tracked.length;

    const avgKcal = daysTracked > 0 ? tracked.reduce((s, d) => s + d.totalKcal, 0) / daysTracked : 0;
    const avgProtein = daysTracked > 0 ? tracked.reduce((s, d) => s + d.totalProtein, 0) / daysTracked : 0;
    const avgCarbs = daysTracked > 0 ? tracked.reduce((s, d) => s + d.totalCarbs, 0) / daysTracked : 0;
    const avgFat = daysTracked > 0 ? tracked.reduce((s, d) => s + d.totalFat, 0) / daysTracked : 0;

    const goals = this.getGoals();
    let goalAdherencePercent = 0;
    if (goals && daysTracked > 0) {
      const metGoalDays = tracked.filter(d => {
        const kcalOk = !goals.dailyKcalGoal || (d.totalKcal >= goals.dailyKcalGoal * 0.8 && d.totalKcal <= goals.dailyKcalGoal * 1.2);
        return kcalOk;
      }).length;
      goalAdherencePercent = Math.round((metGoalDays / daysTracked) * 100);
    }

    return {
      startDate,
      endDate,
      dailySummaries,
      avgKcal: Math.round(avgKcal),
      avgProtein: Math.round(avgProtein * 10) / 10,
      avgCarbs: Math.round(avgCarbs * 10) / 10,
      avgFat: Math.round(avgFat * 10) / 10,
      daysTracked,
      goalAdherencePercent,
    };
  }

  getGoals(): NutritionGoals | null {
    const userId = this.auth.getCurrentUserId();
    if (!userId) return null;

    const goals = this.db.getNutritionGoals();

    if (!goals) return null;

    const g = goals;
    return {
      ...g,
      trackFiber: !!g.trackFiber,
      trackSugar: !!g.trackSugar,
      trackSodium: !!g.trackSodium,
    };
  }

  setGoals(goals: Omit<NutritionGoals, 'userId'>): void {
    const userId = this.auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated to set goals');

    const now = new Date().toISOString();
    const existing = this.getGoals();

    if (existing) {
      this.db.exec(
        `UPDATE nutrition_goals
         SET dailyKcalGoal = ?, proteinGoal = ?, carbsGoal = ?, fatGoal = ?,
             fiberGoal = ?, sugarGoal = ?, sodiumGoal = ?,
             trackFiber = ?, trackSugar = ?, trackSodium = ?, goalType = ?,
             updatedAt = ?
         WHERE userId = ?`,
        [
          goals.dailyKcalGoal, goals.proteinGoal, goals.carbsGoal, goals.fatGoal,
          goals.fiberGoal || null, goals.sugarGoal || null, goals.sodiumGoal || null,
          goals.trackFiber ? 1 : 0, goals.trackSugar ? 1 : 0, goals.trackSodium ? 1 : 0,
          goals.goalType || 'custom', now, userId,
        ]
      );
    } else {
      this.db.exec(
        `INSERT INTO nutrition_goals (userId, dailyKcalGoal, proteinGoal, carbsGoal, fatGoal, fiberGoal, sugarGoal, sodiumGoal, trackFiber, trackSugar, trackSodium, goalType, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId, goals.dailyKcalGoal, goals.proteinGoal, goals.carbsGoal, goals.fatGoal,
          goals.fiberGoal || null, goals.sugarGoal || null, goals.sodiumGoal || null,
          goals.trackFiber ? 1 : 0, goals.trackSugar ? 1 : 0, goals.trackSodium ? 1 : 0,
          goals.goalType || 'custom', now,
        ]
      );
    }
    this.dataEvents.emit('nutrition_goals', existing ? 'update' : 'create');
  }

  getLogsForRange(startDate: string, endDate: string): NutritionLog[] {
    const userId = this.auth.getCurrentUserId();
    if (!userId) return [];
    return this.db.getNutritionLogsForRange(startDate, endDate) as NutritionLog[];
  }

  deleteLog(logId: string): void {
    // Include userId check to prevent deleting another user's log (BUG-13)
    const userId = this.db.getCurrentUserId();
    this.db.exec('DELETE FROM nutrition_logs WHERE id = ? AND userId = ?', [logId, userId]);
    this.dataEvents.emit('nutrition_logs', 'delete', logId);
  }

  getDefaultGoals(): Omit<NutritionGoals, 'userId'> {
    return {
      dailyKcalGoal: 2000,
      proteinGoal: 50,
      carbsGoal: 275,
      fatGoal: 70,
      fiberGoal: 25,
      sugarGoal: 50,
      sodiumGoal: 2300,
    };
  }

  getPresetGoals(type: string): Omit<NutritionGoals, 'userId'> {
    switch (type) {
      case 'weight_loss':
        return { dailyKcalGoal: 1500, proteinGoal: 100, carbsGoal: 150, fatGoal: 50, fiberGoal: 30, sugarGoal: 30, sodiumGoal: 2000, goalType: 'weight_loss' };
      case 'muscle_gain':
        return { dailyKcalGoal: 2800, proteinGoal: 150, carbsGoal: 350, fatGoal: 80, fiberGoal: 30, sugarGoal: 60, sodiumGoal: 2500, goalType: 'muscle_gain' };
      case 'maintenance':
        return { dailyKcalGoal: 2000, proteinGoal: 75, carbsGoal: 250, fatGoal: 65, fiberGoal: 25, sugarGoal: 50, sodiumGoal: 2300, goalType: 'maintenance' };
      default:
        return this.getDefaultGoals();
    }
  }

  private getEmptySummary(date: string): DailyNutritionSummary {
    return {
      date,
      totalKcal: 0, totalProtein: 0, totalCarbs: 0, totalFat: 0,
      totalFiber: 0, totalSugar: 0, totalSodium: 0,
    };
  }

  private formatDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
}

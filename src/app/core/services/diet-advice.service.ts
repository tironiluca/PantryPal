import { Injectable, inject } from '@angular/core';
import { daysUntilExpiry } from '../utils/expiry';
import { DbService } from './db.service';
import { AuthService } from './auth.service';
import { NutritionService, NutritionGoals, DailyNutritionSummary } from './nutrition.service';

export interface UseItUpSuggestion {
  expiringItems: Array<{ id: string; name: string; expiry: string; daysLeft: number }>;
  matchedRecipes: Array<{ recipeId: string; recipeName: string; matchCount: number }>;
}

export interface RecipeSuggestion {
  recipeId: string;
  recipeName: string;
  /** Energy and nutrients are of one serving, or of the whole recipe when it does not say how many it makes. */
  perServing: boolean;
  energyKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fitScore: number;       // 0-100
  pantryPercent: number;  // % of ingredients available
}

/** A translation key under nutrition.tips, with its parameters. The view translates it, so it follows a language switch. */
export interface AdviceInsight {
  key: string;
  params?: Record<string, number>;
}

export interface DietAdvice {
  remainingKcal: number;
  remainingProtein: number;
  remainingCarbs: number;
  remainingFat: number;
  suggestedRecipes: RecipeSuggestion[];
  insights: AdviceInsight[];
  mealTypeRecommendation: 'breakfast' | 'lunch' | 'dinner' | 'snack';
}

@Injectable({ providedIn: 'root' })
export class DietAdviceService {
  private db = inject(DbService);
  private auth = inject(AuthService);
  private nutritionService = inject(NutritionService);

  generateAdvice(summary: DailyNutritionSummary, goals: NutritionGoals): DietAdvice {
    const remainingKcal = Math.max(0, goals.dailyKcalGoal - summary.totalKcal);
    const remainingProtein = Math.max(0, goals.proteinGoal - summary.totalProtein);
    const remainingCarbs = Math.max(0, goals.carbsGoal - summary.totalCarbs);
    const remainingFat = Math.max(0, goals.fatGoal - summary.totalFat);

    const suggestedRecipes = this.suggestRecipes(remainingKcal, remainingProtein, remainingCarbs, remainingFat);
    const insights = this.buildInsights(summary, goals, remainingKcal, remainingProtein, remainingCarbs, remainingFat);
    const mealTypeRecommendation = this.recommendMealType();

    return {
      remainingKcal,
      remainingProtein,
      remainingCarbs,
      remainingFat,
      suggestedRecipes,
      insights,
      mealTypeRecommendation,
    };
  }

  private suggestRecipes(
    remainingKcal: number,
    remainingProtein: number,
    remainingCarbs: number,
    remainingFat: number
  ): RecipeSuggestion[] {
    const userId = this.auth.getCurrentUserId();
    if (!userId) return [];

    // Get all recipes
    const recipes = this.db.queryByUser<{ id: string; name: string; servings: number | null }>('recipes');

    const scored: RecipeSuggestion[] = [];

    for (const recipe of recipes) {
      const whole = this.nutritionService.getRecipeNutrition(recipe.id);
      if (!whole || whole.energyKcal === 0) continue;

      // The goals are one person's, so compare one serving with them.
      const perServing = !!recipe.servings && recipe.servings > 0;
      const servings = perServing ? recipe.servings! : 1;
      const nutrition = {
        energyKcal: Math.round(whole.energyKcal / servings),
        proteinG: whole.proteinG / servings,
        carbsG: whole.carbsG / servings,
        fatG: whole.fatG / servings,
      };

      // Score: how well does this recipe fill remaining without overshoot
      const kcalScore = this.scoreFit(nutrition.energyKcal, remainingKcal);
      const proteinScore = this.scoreFit(nutrition.proteinG, remainingProtein);
      const carbsScore = this.scoreFit(nutrition.carbsG, remainingCarbs);
      const fatScore = this.scoreFit(nutrition.fatG, remainingFat);

      const fitScore = Math.round((kcalScore * 0.4 + proteinScore * 0.3 + carbsScore * 0.2 + fatScore * 0.1) * 100);

      // Check ingredient availability
      const pantryPercent = this.getIngredientAvailability(recipe.id, userId);

      scored.push({
        recipeId: recipe.id,
        recipeName: recipe.name,
        perServing,
        energyKcal: nutrition.energyKcal,
        proteinG: nutrition.proteinG,
        carbsG: nutrition.carbsG,
        fatG: nutrition.fatG,
        fitScore,
        pantryPercent,
      });
    }

    return scored
      .sort((a, b) => b.fitScore - a.fitScore)
      .slice(0, 5);
  }

  /**
   * Score how well `value` fits `remaining`. 1.0 = perfect fill, 0.0 = massive overshoot or irrelevant.
   */
  private scoreFit(value: number, remaining: number): number {
    if (remaining <= 0) return 0.5; // Goal already met, any addition is neutral
    const ratio = value / remaining;
    if (ratio <= 0) return 0;
    if (ratio <= 1) return ratio; // Partial fill: proportional score
    return Math.max(0, 1 - (ratio - 1)); // Overshoot penalty
  }

  public getIngredientAvailability(recipeId: string, userId: string): number {
    const recipeIngredients = this.db.getRecipeIngredients(recipeId);

    if (recipeIngredients.length === 0) return 100;

    let inStock = 0;
    for (const ri of recipeIngredients) {
      if (this.db.getInventoryForIngredient(ri.ingredientId).length > 0) inStock++;
    }

    return Math.round((inStock / recipeIngredients.length) * 100);
  }

  private buildInsights(
    summary: DailyNutritionSummary,
    goals: NutritionGoals,
    remainingKcal: number,
    remainingProtein: number,
    remainingCarbs: number,
    remainingFat: number
  ): AdviceInsight[] {
    const insights: AdviceInsight[] = [];

    const kcalPct = goals.dailyKcalGoal > 0 ? (summary.totalKcal / goals.dailyKcalGoal) * 100 : 0;
    const proteinPct = goals.proteinGoal > 0 ? (summary.totalProtein / goals.proteinGoal) * 100 : 0;
    const carbsPct = goals.carbsGoal > 0 ? (summary.totalCarbs / goals.carbsGoal) * 100 : 0;

    if (kcalPct > 110) {
      insights.push({ key: 'nutrition.tips.caloriesOver', params: { kcal: Math.round(summary.totalKcal - goals.dailyKcalGoal) } });
    } else if (goals.dailyKcalGoal > 0 && kcalPct < 50 && new Date().getHours() > 14) {
      insights.push({ key: 'nutrition.tips.caloriesLeft', params: { kcal: Math.round(remainingKcal) } });
    } else if (kcalPct >= 90 && kcalPct <= 110) {
      insights.push({ key: 'nutrition.tips.caloriesOnTrack' });
    }

    if (goals.proteinGoal > 0 && proteinPct < 60) {
      insights.push({ key: 'nutrition.tips.proteinLow', params: { grams: Math.round(remainingProtein) } });
    } else if (proteinPct >= 100) {
      insights.push({ key: 'nutrition.tips.proteinMet' });
    }

    if (carbsPct > 130) {
      insights.push({ key: 'nutrition.tips.carbsHigh' });
    }

    if (goals.trackFiber && summary.totalFiber < (goals.fiberGoal || 25) * 0.5) {
      insights.push({ key: 'nutrition.tips.fiberLow' });
    }

    if (insights.length === 0) {
      insights.push({ key: 'nutrition.tips.balanced' });
    }

    return insights;
  }

  private recommendMealType(): 'breakfast' | 'lunch' | 'dinner' | 'snack' {
    const hour = new Date().getHours();
    if (hour < 10) return 'breakfast';
    if (hour < 14) return 'lunch';
    if (hour < 20) return 'dinner';
    return 'snack';
  }

  getUseItUpSuggestions(withinDays = 3): UseItUpSuggestion {
    const userId = this.auth.getCurrentUserId();
    // Local calendar days, the same count the inventory chips use.
    const expiring = this.db.getExpiringInventory()
      .map(item => ({ ...item, daysLeft: daysUntilExpiry(item.expiry) }))
      .filter(item => item.daysLeft >= 0 && item.daysLeft <= withinDays);

    if (expiring.length === 0) {
      return { expiringItems: [], matchedRecipes: [] };
    }

    const expiringIngredientIds = [...new Set(expiring.map((e: any) => e.ingredientId as string))];

    const expiringItems = expiring.map((e: any) => ({
      id: e.id,
      // Free-text items store the typed name as their ingredientId (see InventoryEditDialog),
      // so fall back to it, as the inventory list does.
      name: e.name ?? e.ingredientId,
      expiry: e.expiry,
      daysLeft: e.daysLeft,
    }));

    const matchedRecipes = this.db.getRecipesUsingIngredients(expiringIngredientIds)
      .map(recipe => ({
        recipeId: recipe.id,
        recipeName: recipe.name,
        matchCount: recipe.matchedIngredientIds.length,
      }))
      .sort((a: any, b: any) => b.matchCount - a.matchCount)
      .slice(0, 3);

    return { expiringItems, matchedRecipes };
  }
}

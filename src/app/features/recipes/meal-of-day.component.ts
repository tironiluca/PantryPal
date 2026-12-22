import { ChangeDetectorRef, Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { daysUntilExpiry } from '../../core/utils/expiry';

import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoModule } from '@jsverse/transloco';
import { PluralPipe } from '../../shared/pipes/plural.pipe';
import { DbService } from '../../core/services/db.service';
import { UnitConverterService, Unit } from '../../core/services/unit-converter.service';
import { DataEventsService } from '../../core/services/data-events.service';

interface ScoredRecipe {
  recipe: any;
  score: number;
  missing: string[];
  availableCount: number;
  totalCount: number;
  /** Raw points taken off because the recipe was suggested recently. */
  penalty: number;
}

@Component({
  standalone: true,
  selector: 'pp-meal-of-day',
  imports: [MatCardModule, MatChipsModule, MatIconModule, MatButtonModule, TranslocoModule, PluralPipe],
  templateUrl: './meal-of-day.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./meal-of-day.component.scss'],
})
export class MealOfDayComponent {
  private db = inject(DbService);
  private unitConverter = inject(UnitConverterService);

  recipe: any = null;
  missing: string[] = [];
  score = 0;
  availableCount = 0;
  totalCount = 0;
  expiringIngredients: string[] = [];
  private excludedRecipeIds: Set<string> = new Set();
  /** The recently-suggested penalty the recipe on screen was scored with. */
  private shownPenalty = 0;

  constructor() {
    this.selectBestRecipe();
    const changeDetector = inject(ChangeDetectorRef);
    inject(DataEventsService)
      .on('recipes', 'recipe_ingredients', 'ingredients', 'inventory')
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.reload();
        // Plain fields under the OnPush home shell: a change outside a user action is not rendered unless marked.
        changeDetector.markForCheck();
      });
  }

  refreshSuggestion(): void {
    if (this.recipe) {
      this.excludedRecipeIds.add(this.recipe.id);
    }
    this.selectBestRecipe();
  }

  /**
   * After a sync or an edit elsewhere: the same suggestion with fresh data, not a new one,
   * which only "Get another suggestion" asks for. A new one is picked if its recipe is gone.
   */
  private reload(): void {
    const current = this.recipe && this.db.queryByUser<{ id: string }>('recipes').find(r => r.id === this.recipe.id);
    if (current) {
      // Its own penalty again: being on screen marked it as suggested just now.
      this.show(this.scoreRecipe(current, this.shownPenalty));
    } else {
      this.selectBestRecipe();
    }
  }

  private selectBestRecipe(): void {
    const recipes = this.db.queryByUser<any>('recipes');
    if (recipes.length === 0) {
      this.recipe = null;
      return;
    }

    // Score all recipes
    const scoredRecipes = recipes
      .filter(r => !this.excludedRecipeIds.has(r.id))
      .map(recipe => this.scoreRecipe(recipe));

    // If all recipes have been excluded, reset and try again
    if (scoredRecipes.length === 0) {
      this.excludedRecipeIds.clear();
      this.selectBestRecipe();
      return;
    }

    // Sort by score (highest first)
    scoredRecipes.sort((a, b) => b.score - a.score);

    // Select best match
    const best = scoredRecipes[0];
    this.show(best);

    // Track as suggested
    this.markAsSuggested(best.recipe.id);
  }

  private show(scored: ScoredRecipe): void {
    this.recipe = scored.recipe;
    this.missing = scored.missing;
    this.score = Math.round(scored.score);
    this.availableCount = scored.availableCount;
    this.totalCount = scored.totalCount;
    this.shownPenalty = scored.penalty;

    // Find expiring ingredients used in this recipe
    this.findExpiringIngredients(scored.recipe.id);
  }

  private scoreRecipe(recipe: any, penalty = this.recentPenalty(recipe.id)): ScoredRecipe {
    let score = 0;
    const missing: string[] = [];
    const expiringUsed: string[] = [];
    let availableCount = 0;

    const ingredients = this.db.getRecipeIngredients(recipe.id);

    const totalCount = ingredients.length;

    for (const ing of ingredients) {
      const { name, inventory: inventoryItems } = this.db.getIngredientInventory(ing.ingredientId);

      // Convert all inventory quantities to the recipe's required unit and sum them
      const items = inventoryItems.map((item: any) => ({
        quantity: item.quantity,
        unit: item.unit as Unit,
      }));

      const totalAvailable = this.unitConverter.sumQuantities(items, ing.unit as Unit) || 0;
      const soonestExpiry = inventoryItems
        .filter((item: any) => item.expiry)
        .map((item: any) => item.expiry)
        .sort()[0]; // Get earliest expiry date

      // Score based on availability (0-10 points per ingredient)
      if (totalAvailable >= ing.quantity) {
        score += 10;
        availableCount++;

        // Bonus for using ingredients expiring soon (0-5 points)
        if (soonestExpiry) {
          const daysUntilExpiry = this.getDaysUntil(soonestExpiry);
          if (daysUntilExpiry < 7 && daysUntilExpiry >= 0) {
            const bonus = Math.max(0, 5 - daysUntilExpiry);
            score += bonus;
            expiringUsed.push(ing.ingredientId);
          }
        }
      } else if (totalAvailable > 0) {
        // Partial availability
        score += 5 * (totalAvailable / ing.quantity);
      } else {
        missing.push(name || ing.ingredientId);
      }
    }

    // Penalty for recently suggested recipes
    score -= penalty;

    // Normalize score to 0-100 range
    const maxScore = totalCount * 15; // 10 points + 5 bonus per ingredient
    score = maxScore > 0 ? (score / maxScore) * 100 : 0;

    return {
      recipe,
      score: Math.max(0, score),
      missing,
      availableCount,
      totalCount,
      penalty,
    };
  }

  /** Raw points off for a recipe suggested in the last 7 days, fading as days pass. */
  private recentPenalty(recipeId: string): number {
    const lastSuggested = localStorage.getItem(`recipe-suggested-${recipeId}`);
    if (!lastSuggested) return 0;
    const daysSince = (Date.now() - Number(lastSuggested)) / 86400000;
    return daysSince < 7 ? 10 * (7 - daysSince) : 0;
  }

  private getDaysUntil(dateStr: string): number {
    return daysUntilExpiry(dateStr);
  }

  private markAsSuggested(recipeId: string): void {
    localStorage.setItem(`recipe-suggested-${recipeId}`, String(Date.now()));
  }

  private findExpiringIngredients(recipeId: string): void {
    this.expiringIngredients = [];
    const ingredients = this.db.getRecipeIngredients(recipeId);

    for (const ing of ingredients) {
      const inventory = this.db
        .getIngredientInventory(ing.ingredientId)
        .inventory.filter(item => item.expiry)
        .sort((a, b) => (a.expiry ?? '').localeCompare(b.expiry ?? ''))[0];

      if (inventory?.expiry) {
        const daysUntilExpiry = this.getDaysUntil(inventory.expiry);
        if (daysUntilExpiry < 7 && daysUntilExpiry >= 0) {
          this.expiringIngredients.push(ing.ingredientId);
        }
      }
    }
  }
}

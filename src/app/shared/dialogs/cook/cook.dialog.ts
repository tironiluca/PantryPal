import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { CookingService } from '../../../core/services/cooking.service';
import { DbService } from '../../../core/services/db.service';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { NumberFormatService } from '../../../core/services/number-format.service';
import { EatenMeal, NutritionService } from '../../../core/services/nutrition.service';
import { PluralService } from '../../../core/services/plural.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { CookLine, CookStatus } from '../../../core/utils/cook-plan';
import { toLocalDateString } from '../../../core/utils/expiry';
import { MEAL_TYPES, MealType, mealTypeAt } from '../../../core/utils/meal-type';
import { recipeSteps } from '../../../core/utils/recipe-steps';
import { timesToCook } from '../../../core/utils/servings';
import { NumberPipe, QuantityPipe } from '../../pipes/number.pipe';
import { PluralPipe } from '../../pipes/plural.pipe';

export interface CookDialogData {
  recipeId: string;
  /** The planned meal this is for: how many people it feeds, and when. It is marked complete too. */
  meal?: { id: string; servings: number; date: string; mealType: MealType };
}

const ICONS: Record<CookStatus, string> = {
  enough: 'check_circle',
  shared: 'group',
  short: 'error_outline',
  none: 'error_outline',
  units: 'help_outline',
  free: 'check_circle',
};

const MAX_TIMES = 20;
const HALF = 0.5;

/**
 * A recipe scaled to the servings wanted, with what cooking it takes from the inventory (F10), and
 * what the user ate of it for the nutrition log. Closes with true when something changed.
 */
@Component({
  standalone: true,
  selector: 'pp-cook-dialog',
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatIconModule,
    TranslocoModule,
    NumberPipe,
    QuantityPipe,
    PluralPipe,
  ],
  templateUrl: './cook.dialog.html',
  styleUrls: ['./cook.dialog.scss'],
})
export class CookDialog {
  private cooking = inject(CookingService);
  private db = inject(DbService);
  private errorHandler = inject(ErrorHandlerService);
  private format = inject(NumberFormatService);
  private nutrition = inject(NutritionService);
  private plural = inject(PluralService);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private ref = inject<MatDialogRef<CookDialog, boolean>>(MatDialogRef);

  readonly data = inject<CookDialogData>(MAT_DIALOG_DATA);
  readonly recipe = this.db.getRecipe(this.data.recipeId);
  readonly steps = recipeSteps(this.recipe?.steps);
  readonly icons = ICONS;

  /** How many servings the recipe makes. Some imports do not say; then the amount is a plain multiple. */
  readonly makes = this.recipe?.servings && this.recipe.servings > 0 ? this.recipe.servings : null;
  readonly amount = signal(this.data.meal?.servings ?? this.makes ?? 1);
  readonly max = MAX_TIMES * (this.makes ?? 1);
  readonly times = computed(() => timesToCook(this.amount(), this.makes));
  readonly lines = computed(() => this.cooking.plan(this.data.recipeId, this.times()));
  readonly takesSomething = computed(() => this.lines().some(line => line.takes.length > 0));

  readonly mealTypes = MEAL_TYPES;
  readonly serving = this.nutrition.servingNutrition(this.data.recipeId);
  readonly mealType = signal(this.data.meal?.mealType ?? mealTypeAt(new Date()));
  /** Someone with goals keeps a log. For anyone else it is a choice. */
  readonly logging = signal(!!this.serving.perServing && !!this.nutrition.getGoals());
  private readonly wanted = signal(1);
  /** What the user ate, not what was cooked: a meal for four is one serving each. */
  readonly eaten = computed(() => Math.min(this.wanted(), this.amount()));

  eat(by: number): void {
    this.wanted.set(Math.min(this.amount(), Math.max(HALF, this.eaten() + by)));
  }

  /** The day a planned meal is logged on. A method, so it follows a language change. */
  plannedDay(): string {
    return this.data.meal ? this.format.day(this.data.meal.date) : '';
  }

  private entry(): EatenMeal | undefined {
    if (!this.logging()) return undefined;
    const meal = this.data.meal;
    return {
      date: meal?.date ?? toLocalDateString(new Date()),
      mealType: this.mealType(),
      recipeId: this.data.recipeId,
      servings: this.eaten(),
      mealPlanId: meal?.id,
    };
  }

  /** The texts for what was done, as one message. */
  private message(...keys: (string | false)[]): string {
    return keys.filter(key => !!key).map(key => this.transloco.translate(key as string)).join('. ');
  }

  change(by: number): void {
    this.amount.update(amount => Math.min(this.max, Math.max(1, amount + by)));
  }

  /** What is there and what stays, in the recipe's unit. A method, so it follows a language change. */
  stock(line: CookLine): string {
    const amount = (quantity: number, unit = line.unit) => this.plural.quantity(quantity, unit);
    return this.transloco.translate(`cook.status.${line.status}`, {
      have: amount(line.have),
      left: amount(Math.max(0, line.have - line.needed)),
      missing: amount(line.needed - line.have),
      other: line.incomparable.map(item => amount(item.quantity, item.unit)).join(', '),
    });
  }

  cook(): void {
    try {
      const open = this.cooking.cook(this.data.recipeId, this.times(), this.data.meal?.id, this.entry());
      if (open.length === 0) this.snackbar.success(this.message('cook.updated', this.logging() && 'cook.log.done'));
      else {
        const names = open.map(line => line.name).join(', ');
        const updated = this.transloco.translate('cook.updatedPartly', { names });
        this.snackbar.warning(this.logging() ? `${updated}. ${this.message('cook.log.done')}` : updated);
      }
      this.ref.close(true);
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('cook.failed'));
    }
  }

  /** Mark the planned meal complete, log what was eaten, or both. The inventory stays as it is. */
  finish(): void {
    const meal = this.data.meal;
    try {
      this.cooking.finish(meal?.id, this.entry());
      this.snackbar.success(this.message(!!meal && 'mealPlan.markedComplete', this.logging() && 'cook.log.done'));
      this.ref.close(true);
    } catch (error) {
      this.errorHandler.handle(error, this.message(meal ? 'mealPlan.failedSave' : 'cook.log.failed'));
    }
  }
}

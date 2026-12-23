import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { CookingService } from '../../../core/services/cooking.service';
import { DbService } from '../../../core/services/db.service';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { MealPlanService } from '../../../core/services/meal-plan.service';
import { PluralService } from '../../../core/services/plural.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { CookLine, CookStatus } from '../../../core/utils/cook-plan';
import { recipeSteps } from '../../../core/utils/recipe-steps';
import { timesToCook } from '../../../core/utils/servings';
import { QuantityPipe } from '../../pipes/number.pipe';
import { PluralPipe } from '../../pipes/plural.pipe';

export interface CookDialogData {
  recipeId: string;
  /** The planned meal this is for, and how many people it feeds. It is marked complete too. */
  meal?: { id: string; servings: number };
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

/** A recipe scaled to the servings wanted, with what cooking it takes from the inventory (F10). Closes with true when something changed. */
@Component({
  standalone: true,
  selector: 'pp-cook-dialog',
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    TranslocoModule,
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
  private mealPlans = inject(MealPlanService);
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
      const open = this.cooking.cook(this.data.recipeId, this.times(), this.data.meal?.id);
      if (open.length === 0) this.snackbar.success(this.transloco.translate('cook.updated'));
      else {
        const names = open.map(line => line.name).join(', ');
        this.snackbar.warning(this.transloco.translate('cook.updatedPartly', { names }));
      }
      this.ref.close(true);
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('cook.failed'));
    }
  }

  completeOnly(): void {
    try {
      this.mealPlans.markAsCompleted(this.data.meal!.id);
      this.snackbar.success(this.transloco.translate('mealPlan.markedComplete'));
      this.ref.close(true);
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('mealPlan.failedSave'));
    }
  }
}

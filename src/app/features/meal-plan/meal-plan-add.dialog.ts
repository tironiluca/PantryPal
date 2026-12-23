import { Component, DestroyRef, inject, Inject, signal, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepicker, MatDatepickerInput, MatDatepickerToggle } from '@angular/material/datepicker';
import { provideDatepickerIntl } from '../../core/services/transloco-datepicker-intl';
import { PhoneDatepickerDirective } from '../../shared/directives/phone-datepicker.directive';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { MealPlanService, MealPlanWithRecipe } from '../../core/services/meal-plan.service';
import { DbService } from '../../core/services/db.service';
import { NutritionService } from '../../core/services/nutrition.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { DataEventsService } from '../../core/services/data-events.service';
import { recipeSteps } from '../../core/utils/recipe-steps';
import { MAX_PLANNED_SERVINGS } from '../../core/utils/servings';

export interface MealPlanDialogData {
  date?: string;
  mealType?: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  mealPlan?: MealPlanWithRecipe; // For editing
}

interface Recipe {
  id: string;
  name: string;
  steps?: string;
  servings?: number | null;
}

@Component({
  selector: 'pp-meal-plan-add-dialog',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatDatepicker,
    MatDatepickerInput,
    MatDatepickerToggle,
    PhoneDatepickerDirective,
    MatCheckboxModule,
    TranslocoModule,
  ],
  // Material's datepicker labels are English-only; these follow the app language.
  providers: [provideDatepickerIntl()],
  templateUrl: './meal-plan-add.dialog.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./meal-plan-add.dialog.scss'],
})
export class MealPlanAddDialog implements OnInit {
  private fb = inject(FormBuilder);
  private mealPlanService = inject(MealPlanService);
  private db = inject(DbService);
  private nutrition = inject(NutritionService);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private dialogRef = inject(MatDialogRef<MealPlanAddDialog>);
  private dataEvents = inject(DataEventsService);
  private destroyRef = inject(DestroyRef);

  form!: FormGroup;
  isEditMode = false;
  readonly maxServings = MAX_PLANNED_SERVINGS;
  recipes = signal<Recipe[]>([]);

  selectedRecipe = signal<Recipe | null>(null);

  constructor(@Inject(MAT_DIALOG_DATA) public data: MealPlanDialogData) {
    this.isEditMode = !!data.mealPlan;
  }

  ngOnInit(): void {
    this.loadRecipes();
    this.initForm();

    // Watch for recipe selection changes
    this.form.get('recipeId')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(recipeId => {
      const recipe = this.recipes().find(r => r.id === recipeId);
      this.selectedRecipe.set(recipe || null);
      this.suggestServings(recipe);
    });
  }

  /** A new meal starts as the whole recipe, until the user says how many people it is for. */
  private suggestServings(recipe?: Recipe): void {
    const servings = this.form.get('servings');
    if (this.isEditMode || !servings?.pristine) return;
    servings.setValue(Math.min(Math.max(Math.round(recipe?.servings || 1), 1), MAX_PLANNED_SERVINGS));
  }

  initForm(): void {
    const mealPlan = this.data.mealPlan;
    const date = mealPlan?.date || this.data.date || this.formatDate(new Date());

    this.form = this.fb.group({
      date: [this.parseDate(date), Validators.required],
      mealType: [mealPlan?.mealType || this.data.mealType || 'dinner', Validators.required],
      recipeId: [mealPlan?.recipeId || '', Validators.required],
      servings: [
        mealPlan?.servings || 1,
        // Whole people: the server's column is an integer, and one refused row stops the table's sync.
        [Validators.required, Validators.min(1), Validators.max(MAX_PLANNED_SERVINGS), Validators.pattern(/^\d+$/)],
      ],
      notes: [mealPlan?.notes || ''],
      completed: [mealPlan?.completed || false],
    });

    // Set initial selected recipe if editing
    if (mealPlan) {
      const recipe = this.recipes().find(r => r.id === mealPlan.recipeId);
      this.selectedRecipe.set(recipe || null);
    }
  }

  /** The preview's steps, one per line. */
  stepsText(recipe: Recipe): string {
    return recipeSteps(recipe.steps).join('\n');
  }

  loadRecipes(): void {
    const allRecipes = this.db.queryByUser<Recipe>('recipes');
    this.recipes.set(allRecipes);
  }

  /** A plan says how many people it feeds, so say what the recipe makes. */
  servingsHint(): string {
    const makes = this.selectedRecipe()?.servings ?? 0;
    return makes > 0
      ? this.transloco.translate('mealPlan.recipeMakes', { makes })
      : this.transloco.translate('mealPlan.numberOfServings');
  }

  onSave(): void {
    if (this.form.invalid) {
      this.snackbar.error(this.transloco.translate('common.fillRequiredFields'));
      return;
    }

    const formValue = this.form.value;
    const dateString = this.formatDate(formValue.date);

    try {
      if (this.isEditMode && this.data.mealPlan) {
        // Update existing meal plan
        this.mealPlanService.updateMeal(this.data.mealPlan.id, {
          date: dateString,
          mealType: formValue.mealType,
          recipeId: formValue.recipeId,
          servings: formValue.servings,
          notes: formValue.notes,
          completed: formValue.completed,
        });
        if (this.data.mealPlan.completed && !formValue.completed) this.nutrition.unlogMeal(this.data.mealPlan.id);
      } else {
        // Add new meal plan
        this.mealPlanService.addMeal(
          dateString,
          formValue.mealType,
          formValue.recipeId,
          formValue.servings,
          formValue.notes
        );
      }

      this.dataEvents.emit('meal_plans', this.isEditMode ? 'update' : 'create');
      this.dialogRef.close(true);
    } catch (error) {
      console.error('Failed to save meal plan:', error);
      this.snackbar.error(this.transloco.translate('mealPlan.failedSave'));
    }
  }

  onCancel(): void {
    this.dialogRef.close(false);
  }

  private formatDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private parseDate(dateString: string): Date {
    const [year, month, day] = dateString.split('-').map(Number);
    return new Date(year, month - 1, day);
  }
}

import { Component, inject, signal } from '@angular/core';

import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatStepperModule } from '@angular/material/stepper';
import { MatCardModule } from '@angular/material/card';
import { MatListModule } from '@angular/material/list';
import { MatSelectModule } from '@angular/material/select';
import { MatChipsModule } from '@angular/material/chips';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  RecipeImportService,
  ImportedRecipe,
  ParsedIngredient,
} from '../../core/services/recipe-import.service';
import {
  IngredientMatchingService,
  IngredientMappingResult,
} from '../../core/services/ingredient-matching.service';
import { DbService } from '../../core/services/db.service';
import { SnackbarService } from '../../core/services/snackbar.service';

import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { ErrorHandlerService } from '../../core/services/error-handler.service';
import { PluralPipe } from '../../shared/pipes/plural.pipe';
import { QuantityPipe } from '../../shared/pipes/number.pipe';
interface IngredientMapping {
  original: ParsedIngredient;
  matchResult: IngredientMappingResult;
  selectedIngredientId: string | null;
  createNew: boolean;
}

@Component({
  selector: 'pp-recipe-import-dialog',
  standalone: true,
  imports: [
    QuantityPipe,
    PluralPipe,
    TranslocoModule,
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatStepperModule,
    MatCardModule,
    MatListModule,
    MatSelectModule,
    MatChipsModule,
    MatTooltipModule,
  ],
  templateUrl: './recipe-import.dialog.html',
  styleUrls: ['./recipe-import.dialog.scss'],
})
export class RecipeImportDialog {
  private fb = inject(FormBuilder);
  private recipeImportService = inject(RecipeImportService);
  private ingredientMatcher = inject(IngredientMatchingService);
  private db = inject(DbService);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private errorHandler = inject(ErrorHandlerService);
  private dialogRef = inject(MatDialogRef<RecipeImportDialog>);

  urlForm!: FormGroup;
  loading = signal(false);
  saving = signal(false);
  error = signal<string | null>(null);
  importedRecipe = signal<ImportedRecipe | null>(null);
  ingredientMappings = signal<IngredientMapping[]>([]);

  constructor() {
    this.urlForm = this.fb.group({
      url: ['', [Validators.required, Validators.pattern(/^https?:\/\/.+/)]],
    });
  }

  async fetchRecipe(): Promise<void> {
    if (this.urlForm.invalid) {
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    try {
      const url = this.urlForm.value.url;
      const recipe = await this.recipeImportService.importFromUrl(url);
      this.importedRecipe.set(recipe);

      // Parse ingredients and create mappings
      const parsedIngredients = this.recipeImportService.parseIngredientsWithQuantities(
        recipe.ingredients
      );
      const ingredientNames = parsedIngredients.map(p => p.ingredientName);
      const mappingResults = this.ingredientMatcher.mapIngredients(ingredientNames);

      const mappings: IngredientMapping[] = parsedIngredients.map((parsed, index) => ({
        original: parsed,
        matchResult: mappingResults[index],
        selectedIngredientId: mappingResults[index].bestMatch?.ingredientId || null,
        createNew: !mappingResults[index].bestMatch,
      }));

      this.ingredientMappings.set(mappings);
      this.snackbar.success(this.transloco.translate('recipes.recipeFetched'));
    } catch (err) {
      this.error.set(this.errorHandler.detail(err));
      this.snackbar.error(this.transloco.translate('recipes.failedFetch'));
    } finally {
      this.loading.set(false);
    }
  }

  async saveRecipe(): Promise<void> {
    const recipe = this.importedRecipe();
    if (!recipe) return;

    this.saving.set(true);

    try {
      const userId = this.db.getCurrentUserId();
      if (!userId) {
        throw new Error('User must be authenticated');
      }

      // Create recipe
      const recipeId = `rec-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
      const now = new Date().toISOString();

      this.db.createImportedRecipe({
        id: recipeId,
        name: recipe.name,
        steps: recipe.instructions,
        userId,
        sourceUrl: recipe.sourceUrl,
        sourceName: recipe.sourceName || null,
        importedAt: now,
        imageUrl: recipe.imageUrl || null,
        prepTime: recipe.prepTime || null,
        cookTime: recipe.cookTime || null,
        servings: recipe.servings || null,
        createdAt: now,
        updatedAt: now,
      });

      for (const mapping of this.ingredientMappings()) {
        const ingredientId = mapping.selectedIngredientId
          || this.ingredientMatcher.createIngredientFromImport(mapping.original.ingredientName);

        this.db.addRecipeIngredient({
          recipeId,
          ingredientId,
          quantity: mapping.original.quantity,
          unit: mapping.original.unit,
          userId,
          createdAt: now,
          updatedAt: now,
        });
      }

      this.snackbar.success(this.transloco.translate('recipes.recipeImported', { name: recipe.name }));
      this.dialogRef.close(recipeId);
    } catch (err) {
      console.error('Failed to save recipe:', err);
      this.snackbar.error(this.transloco.translate('recipes.failedImport'));
    } finally {
      this.saving.set(false);
    }
  }
}

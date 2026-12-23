import { ChangeDetectorRef, Component, inject, signal, DestroyRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatChipsModule } from '@angular/material/chips';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { RouterModule } from '@angular/router';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { DbService } from '../../core/services/db.service';
import { CookingService } from '../../core/services/cooking.service';
import { CookDialog, CookDialogData } from '../../shared/dialogs/cook/cook.dialog';
import { RecipeEditDialog } from './recipe-edit.dialog';
import { RecipeImportDialog } from './recipe-import.dialog';
import { ErrorHandlerService } from '../../core/services/error-handler.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DataEventsService } from '../../core/services/data-events.service';
import { ConfirmDialog } from '../../shared/dialogs/confirm/confirm.dialog';
import { KeyboardService } from '../../core/services/keyboard.service';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { FilterBarComponent } from '../../shared/components/filter-bar/filter-bar.component';
import { FabMenuComponent } from '../../shared/components/fab-menu/fab-menu.component';

@Component({
  standalone: true,
  selector: 'pp-recipe-list',
  imports: [
    PageHeaderComponent,
    FilterBarComponent,
    FabMenuComponent,
    EmptyStateComponent,
    FormsModule,
    RouterModule,
    MatButtonModule,
    MatIconModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatChipsModule,
    MatTooltipModule,
    TranslocoModule,
    SkeletonComponent,
  ],
  templateUrl: './recipe-list.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./recipe-list.component.scss'],
})
export class RecipeListComponent {
  private db = inject(DbService);
  private cooking = inject(CookingService);
  private dialog = inject(MatDialog);
  private errorHandler = inject(ErrorHandlerService);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);
  private dataEvents = inject(DataEventsService);
  private keyboard = inject(KeyboardService);
  private cdr = inject(ChangeDetectorRef);

  @ViewChild(FilterBarComponent) filterBar?: FilterBarComponent;

  rows: any[] = [];
  filteredRows: any[] = [];
  loading = signal(false);
  canCookMap = new Map<string, boolean>();
  searchTerm = '';

  constructor() {
    this.refresh();
    this.dataEvents
      .on('recipes', 'recipe_ingredients', 'inventory')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refresh());

    this.keyboard.addNew$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.add());

    this.keyboard.search$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(text => {
      this.searchTerm = text;
      this.applyFilters();
      this.cdr.markForCheck();
    });

    this.keyboard.focusSearch$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.filterBar?.focusSearch());

    this.keyboard.escape$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.searchTerm = '';
      this.applyFilters();
    });
  }

  refresh() {
    this.loading.set(true);
    try {
      const userId = this.db.getCurrentUserId();
      this.rows = this.db.getRecipesWithIngredientCounts();

      this.computeCanCook(userId);
      this.applyFilters();
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('recipes.failedLoad'));
      this.rows = [];
      this.filteredRows = [];
    } finally {
      this.loading.set(false);
    }
  }

  private computeCanCook(userId: string | null) {
    this.canCookMap.clear();
    if (!userId) return;
    for (const r of this.rows) {
      this.canCookMap.set(r.id, this.cooking.canCook(r.id));
    }
  }

  applyFilters() {
    const term = this.searchTerm.toLowerCase();
    this.filteredRows = term
      ? this.rows.filter(r => r.name.toLowerCase().includes(term))
      : [...this.rows];
  }

  /** Scale the recipe, see what it takes from the inventory, and take it out (F10). */
  cook(row: { id: string }) {
    const data: CookDialogData = { recipeId: row.id };
    // The list follows the inventory events, so there is nothing to do when it closes.
    this.dialog.open(CookDialog, { data, maxWidth: '520px', width: '95vw' });
  }

  add() {
    this.dialog
      .open(RecipeEditDialog, { data: null })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => ok && this.refresh());
  }

  importRecipe() {
    this.dialog
      .open(RecipeImportDialog, { maxWidth: '600px', width: '95vw', maxHeight: '90vh' })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(recipeId => recipeId && this.refresh());
  }

  edit(r: any) {
    if (!this.db.canModify(r)) {
      this.snackbar.info(this.transloco.translate('errors.sharedRowReadOnly'));
      return;
    }
    this.dialog
      .open(RecipeEditDialog, { data: r })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => ok && this.refresh());
  }

  remove(r: any) {
    if (!this.db.canModify(r)) {
      this.snackbar.info(this.transloco.translate('errors.sharedRowReadOnly'));
      return;
    }
    this.dialog
      .open(ConfirmDialog, {
        data: {
          title: this.transloco.translate('recipes.deleteTitle'),
          message: this.transloco.translate('recipes.confirmDelete', { name: r.name }),
          confirmColor: 'warn',
          icon: 'delete',
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => {
        if (!ok) return;
        try {
          this.db.clearRecipeIngredients(r.id, new Date().toISOString());
          this.db.softDelete('recipes', r.id);
          this.dataEvents.emit('recipes', 'delete', r.id);
          this.snackbar.success(this.transloco.translate('recipes.deleted'));
          this.refresh();
        } catch (error) {
          this.errorHandler.handle(error, this.transloco.translate('recipes.failedDelete'));
        }
      });
  }
}

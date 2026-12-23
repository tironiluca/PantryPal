import { ChangeDetectorRef, Component, inject, signal, DestroyRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatChipsModule } from '@angular/material/chips';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { DbService } from '../../core/services/db.service';
import { Ingredient } from '../../core/models/ingredient.model';
import { IngredientEditDialog } from './ingredient-edit/ingredient-edit.dialog';
import { BarcodeScannerDialog } from '../inventory/barcode-scanner.dialog';
import { ProductsService } from '../../core/services/products.service';
import { ErrorHandlerService } from '../../core/services/error-handler.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { DataEventsService } from '../../core/services/data-events.service';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { ConfirmDialog } from '../../shared/dialogs/confirm/confirm.dialog';
import { KeyboardService } from '../../core/services/keyboard.service';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { FilterBarComponent } from '../../shared/components/filter-bar/filter-bar.component';
import { FabMenuComponent } from '../../shared/components/fab-menu/fab-menu.component';

import { PluralPipe } from '../../shared/pipes/plural.pipe';
@Component({
  standalone: true,
  selector: 'pp-ingredient-list',
  imports: [
    PluralPipe,
    PageHeaderComponent,
    FilterBarComponent,
    FabMenuComponent,
    EmptyStateComponent,
    FormsModule,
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
  templateUrl: './ingredient-list.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./ingredient-list.component.scss'],
})
export class IngredientListComponent {
  private db = inject(DbService);
  private dialog = inject(MatDialog);
  private products = inject(ProductsService);
  private errorHandler = inject(ErrorHandlerService);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);
  private dataEvents = inject(DataEventsService);
  private keyboard = inject(KeyboardService);
  private cdr = inject(ChangeDetectorRef);

  @ViewChild(FilterBarComponent) filterBar?: FilterBarComponent;

  rows: Ingredient[] = [];
  filteredRows: Ingredient[] = [];
  loading = signal(false);
  categoryNames = new Map<string, string>();

  searchTerm = '';
  sortColumn = 'name';
  sortDirection: 'asc' | 'desc' = 'asc';

  constructor() {
    this.refresh();
    // Categories too: each card shows its category's name.
    this.dataEvents
      .on('ingredients', 'ingredient_categories')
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
      this.rows = this.db.queryByUser<Ingredient>('ingredients');
      this.loadCategoryNames();
      this.applyFilters();
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('ingredients.failedLoad'));
      this.rows = [];
      this.filteredRows = [];
    } finally {
      this.loading.set(false);
    }
  }

  private loadCategoryNames() {
    try {
      const categories = this.db.query<{ id: string; name: string }>(
        `SELECT id, name FROM ingredient_categories`
      );
      this.categoryNames = new Map(categories.map(c => [c.id, c.name]));
    } catch {
      this.categoryNames = new Map();
    }
  }

  getCategoryName(id?: string): string {
    if (!id) return '';
    const name = this.categoryNames.get(id);
    if (name) return name;
    // The demo row's category has no table row; name it rather than show the id.
    const seedKey = `ingredients.seedCategory.${id}`;
    const seed = this.transloco.translate(seedKey);
    return seed === seedKey ? id : seed;
  }

  applyFilters() {
    let filtered = [...this.rows];

    if (this.searchTerm) {
      const term = this.searchTerm.toLowerCase();
      filtered = filtered.filter(
        item =>
          item.name.toLowerCase().includes(term) ||
          this.getCategoryName(item.categoryId).toLowerCase().includes(term)
      );
    }

    filtered.sort((a, b) => {
      const aVal: any = a[this.sortColumn as keyof Ingredient];
      const bVal: any = b[this.sortColumn as keyof Ingredient];

      if (aVal == null && bVal == null) return 0;
      if (aVal == null) return 1;
      if (bVal == null) return -1;

      const comparison = aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
      return this.sortDirection === 'asc' ? comparison : -comparison;
    });

    this.filteredRows = filtered;
  }

  add() {
    this.dialog
      .open(IngredientEditDialog, { data: null })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => ok && this.refresh());
  }

  scanAndAdd() {
    this.dialog
      .open(BarcodeScannerDialog, { width: '95vw', maxWidth: '450px' })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(code => {
        if (!code) return;
        this.snackbar.info(this.transloco.translate('ingredients.lookingUp'));
        this.products
          .byBarcode(code)
          .pipe(
            takeUntilDestroyed(this.destroyRef),
            catchError(error => {
              this.errorHandler.handleWithMessage(error, this.transloco.translate('ingredients.failedLookup'), 'Product lookup');
              return of(null);
            })
          )
          .subscribe((res: any) => {
            const name: string =
              res?.status === 1
                ? res?.product?.product_name || res?.product?.generic_name || ''
                : '';
            this.dialog
              .open(IngredientEditDialog, { data: name ? ({ name } as any) : null })
              .afterClosed()
              .pipe(takeUntilDestroyed(this.destroyRef))
              .subscribe(ok => ok && this.refresh());
          });
      });
  }

  edit(row: Ingredient) {
    if (!this.db.canModify(row)) {
      this.snackbar.info(this.transloco.translate('errors.sharedRowReadOnly'));
      return;
    }
    this.dialog
      .open(IngredientEditDialog, { data: row })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => ok && this.refresh());
  }

  remove(row: any) {
    if (!this.db.canModify(row)) {
      this.snackbar.info(this.transloco.translate('errors.sharedRowReadOnly'));
      return;
    }
    this.dialog
      .open(ConfirmDialog, {
        data: {
          title: this.transloco.translate('ingredients.deleteTitle'),
          message: this.transloco.translate('ingredients.confirmDelete', { name: row.name }),
          confirmColor: 'warn',
          icon: 'delete',
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => {
        if (!ok) return;
        try {
          this.db.softDelete('ingredients', row.id);
          this.dataEvents.emit('ingredients', 'delete', row.id);
          this.snackbar.success(this.transloco.translate('ingredients.deleted'));
          this.refresh();
        } catch (error) {
          this.errorHandler.handle(error, this.transloco.translate('ingredients.failedDelete'));
        }
      });
  }
}

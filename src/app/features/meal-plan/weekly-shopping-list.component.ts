import { Component, DestroyRef, inject, signal, computed, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { RouterLink } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { MatDividerModule } from '@angular/material/divider';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDatepicker, MatDatepickerInput, MatDatepickerToggle } from '@angular/material/datepicker';
import { provideDatepickerIntl } from '../../core/services/transloco-datepicker-intl';
import { PhoneDatepickerDirective } from '../../shared/directives/phone-datepicker.directive';
import { DateAdapter } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MealPlanService, ShoppingListItem, isToBuy } from '../../core/services/meal-plan.service';
import { ExportService } from '../../core/services/export.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { addDays, startOfWeek } from '../../core/utils/week';
import { toLocalDateString } from '../../core/utils/expiry';
import { PluralService } from '../../core/services/plural.service';
import { DataEventsService } from '../../core/services/data-events.service';

@Component({
  selector: 'pp-weekly-shopping-list',
  standalone: true,
  imports: [
    TranslocoModule,
    EmptyStateComponent,
    RouterLink,
    ReactiveFormsModule,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatListModule,
    MatCheckboxModule,
    MatChipsModule,
    MatDividerModule,
    MatTooltipModule,
    MatDatepicker,
    MatDatepickerInput,
    MatDatepickerToggle,
    PhoneDatepickerDirective,
    MatFormFieldModule,
    MatInputModule,
    MatMenuModule,
  ],
  // Material's datepicker labels are English-only; these follow the app language.
  providers: [provideDatepickerIntl()],
  templateUrl: './weekly-shopping-list.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./weekly-shopping-list.component.scss'],
})
export class WeeklyShoppingListComponent implements OnInit {
  private fb = inject(FormBuilder);
  private mealPlanService = inject(MealPlanService);
  private exportService = inject(ExportService);
  private snackbar = inject(SnackbarService);
  private dateAdapter = inject<DateAdapter<Date>>(DateAdapter);
  private transloco = inject(TranslocoService);
  private plural = inject(PluralService);
  private dataEvents = inject(DataEventsService);
  private destroyRef = inject(DestroyRef);

  private t(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(`shoppingList.${key}`, params);
  }

  dateForm!: FormGroup;
  shoppingList = signal<ShoppingListItem[]>([]);
  checkedItemIds = signal<Set<string>>(new Set());

  totalItems = computed(() => this.shoppingList().length);
  itemsInStock = computed(() => this.shoppingList().filter(item => !isToBuy(item)).length);
  itemsNeeded = computed(() => this.shoppingList().filter(isToBuy).length);
  checkedItems = computed(() => this.checkedItemIds().size);

  ngOnInit(): void {
    const [start, end] = this.weekRange(0);
    this.dateForm = this.fb.group({
      startDate: [start],
      endDate: [end],
    });

    this.loadShoppingList();
    // After the form exists: loadShoppingList reads its dates. Ticked items are kept.
    this.dataEvents
      .on('meal_plans', 'recipes', 'recipe_ingredients', 'ingredients', 'inventory')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadShoppingList());
  }

  loadShoppingList(): void {
    const startDate = this.dateForm.value.startDate;
    const endDate = this.dateForm.value.endDate;

    if (!startDate || !endDate) {
      return;
    }

    const startString = this.formatDate(startDate);
    const endString = this.formatDate(endDate);

    const list = this.mealPlanService.getShoppingListForPeriod(startString, endString);
    this.shoppingList.set(list);
  }

  onDateChange(): void {
    this.loadShoppingList();
  }

  selectThisWeek(): void {
    const [startDate, endDate] = this.weekRange(0);
    this.dateForm.patchValue({ startDate, endDate });
    this.loadShoppingList();
  }

  selectNextWeek(): void {
    const [startDate, endDate] = this.weekRange(1);
    this.dateForm.patchValue({ startDate, endDate });
    this.loadShoppingList();
  }

  /** First and last day of the week `offset` weeks from now, in the locale's week order. */
  private weekRange(offset: number): [Date, Date] {
    const start = addDays(startOfWeek(new Date(), this.dateAdapter.getFirstDayOfWeek()), offset * 7);
    return [start, addDays(start, 6)];
  }

  selectThisMonth(): void {
    const today = new Date();
    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    const endOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);

    this.dateForm.patchValue({
      startDate: startOfMonth,
      endDate: endOfMonth,
    });
    this.loadShoppingList();
  }

  /** An ingredient can have a line per unit, when its amounts cannot be added up. */
  itemKey(item: ShoppingListItem): string {
    return `${item.ingredientId}|${item.unit}`;
  }

  toggleCheck(key: string): void {
    const checked = new Set(this.checkedItemIds());
    if (checked.has(key)) {
      checked.delete(key);
    } else {
      checked.add(key);
    }
    this.checkedItemIds.set(checked);
  }

  isChecked(key: string): boolean {
    return this.checkedItemIds().has(key);
  }

  clearChecked(): void {
    this.checkedItemIds.set(new Set());
    this.snackbar.success(this.t('clearedChecked'));
  }

  exportToPdf(): void {
    const items = this.shoppingList();
    if (items.length === 0) {
      this.snackbar.warning(this.t('noItemsToExport'));
      return;
    }

    const dateRange = this.getDateRangeString();
    this.exportService.exportToPdf(items, {
      title: this.t('exportTitle', { range: dateRange }),
      showInventory: true,
      showRecipes: true,
    });
    this.snackbar.success(this.t('pdfDownloaded'));
  }

  exportToCsv(): void {
    const items = this.shoppingList();
    if (items.length === 0) {
      this.snackbar.warning(this.t('noItemsToExport'));
      return;
    }

    const dateRange = this.getDateRangeString();
    this.exportService.exportToCsv(items, {
      title: this.t('exportTitle', { range: dateRange }),
      showInventory: true,
      showRecipes: true,
    });
    this.snackbar.success(this.t('csvDownloaded'));
  }

  print(): void {
    const items = this.shoppingList();
    if (items.length === 0) {
      this.snackbar.warning(this.t('noItemsToPrint'));
      return;
    }

    const dateRange = this.getDateRangeString();
    this.exportService.printShoppingList(items, {
      title: this.t('exportTitle', { range: dateRange }),
      showInventory: true,
      showRecipes: true,
    });
  }

  copyToClipboard(): void {
    const items = this.shoppingList();
    if (items.length === 0) {
      this.snackbar.warning(this.t('noItemsToCopy'));
      return;
    }

    // Generate text version of shopping list
    const list = items
      .filter(isToBuy)
      .map(item => `☐ ${item.ingredientName} - ${this.amount(item, item.needed)}`)
      .join('\n');

    // Copy to clipboard
    navigator.clipboard
      .writeText(list)
      .then(() => {
        this.snackbar.success(this.t('copiedToClipboard'));
      })
      .catch(() => {
        this.snackbar.error(this.t('failedCopy'));
      });
  }

  private getDateRangeString(): string {
    const startDate = this.dateForm.value.startDate;
    const endDate = this.dateForm.value.endDate;
    if (startDate && endDate) {
      return this.t('dateRange', { start: this.formatDate(startDate), end: this.formatDate(endDate) });
    }
    return this.t('customRange');
  }

  readonly isToBuy = isToBuy;

  /** `quantity` in the line's unit, or "To taste" for a line without an amount. */
  amount(item: ShoppingListItem, quantity: number): string {
    return item.totalQuantity === 0
      ? this.transloco.translate('cook.status.free')
      : this.formatQuantity(quantity, item.unit);
  }

  formatQuantity(quantity: number, unit: string): string {
    return this.plural.quantity(quantity, unit);
  }

  private formatDate(date: Date): string {
    return toLocalDateString(date);
  }
}

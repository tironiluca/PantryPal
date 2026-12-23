import { afterNextRender, ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, Injector, signal, DestroyRef, ViewChild, ElementRef } from '@angular/core';
import { daysUntilExpiry } from '../../core/utils/expiry';

import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatChipsModule } from '@angular/material/chips';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { DbService } from '../../core/services/db.service';
import { InventoryItem } from '../../core/models/inventory.model';
import { InventoryEditDialog } from './inventory-edit/inventory-edit.dialog';
import { SharedReceipt, SharedReceiptInboxService } from '../../core/services/shared-receipt-inbox.service';
import { ReceiptImportDialog } from './receipt-import.dialog';
import { BarcodeScannerDialog } from './barcode-scanner.dialog';
import { OcrService } from '../../core/services/ocr.service';
import { ErrorHandlerService } from '../../core/services/error-handler.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DataEventsService } from '../../core/services/data-events.service';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { ConfirmDialog } from '../../shared/dialogs/confirm/confirm.dialog';
import { KeyboardService } from '../../core/services/keyboard.service';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import { UseItUpBannerComponent } from '../../shared/components/use-it-up-banner/use-it-up-banner.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { SampleDataService } from '../../core/services/sample-data.service';
import { SampleNoticeComponent } from './welcome/sample-notice.component';
import { WelcomeComponent } from './welcome/welcome.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { FilterBarComponent, FilterTemplateDirective } from '../../shared/components/filter-bar/filter-bar.component';
import { FabMenuComponent } from '../../shared/components/fab-menu/fab-menu.component';

import { PluralPipe } from '../../shared/pipes/plural.pipe';
import { QuantityPipe } from '../../shared/pipes/number.pipe';
@Component({
  selector: 'pp-inventory-list',
  standalone: true,
  imports: [
    QuantityPipe,
    PluralPipe,
    PageHeaderComponent,
    FilterBarComponent,
    FilterTemplateDirective,
    FabMenuComponent,
    EmptyStateComponent,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatChipsModule,
    MatTooltipModule,
    TranslocoModule,
    SkeletonComponent,
    UseItUpBannerComponent,
    WelcomeComponent,
    SampleNoticeComponent,
  ],
  templateUrl: './inventory-list.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./inventory-list.component.scss'],
})
export class InventoryListComponent {
  private db = inject(DbService);
  private dialog = inject(MatDialog);
  private cdr = inject(ChangeDetectorRef);
  private ocr = inject(OcrService);
  private sharedInbox = inject(SharedReceiptInboxService);
  private errorHandler = inject(ErrorHandlerService);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);
  private dataEvents = inject(DataEventsService);
  private keyboard = inject(KeyboardService);
  private samples = inject(SampleDataService);
  private injector = inject(Injector);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  @ViewChild(FilterBarComponent) filterBar?: FilterBarComponent;
  @ViewChild('ocrInput') ocrInput?: ElementRef<HTMLInputElement>;

  rows: InventoryItem[] = [];
  filteredRows: InventoryItem[] = [];
  loading = signal(false);
  /** Nothing anywhere in the account yet: show how to start instead of an empty list (F6). */
  readonly newAccount = signal(false);
  readonly hasSamples = signal(false);
  ingredientNames = new Map<string, string>();

  // Filter/sort state
  searchTerm = '';
  sortColumn = 'expiry';
  sortDirection: 'asc' | 'desc' = 'asc';
  locationFilter: string | null = null;
  expiringFilter: 'all' | 'week' | 'month' | 'expired' = 'all';

  constructor() {
    this.refresh();
    afterNextRender(() => void this.openSharedReceipt(), { injector: this.injector });
    this.dataEvents
      // Recipes and meals only decide between the first-run guide, the sample notice and the plain empty state.
      .on('inventory', 'ingredients', 'recipes', 'meal_plans')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refresh());

    this.keyboard.addNew$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.add());

    this.keyboard.search$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(text => {
      this.clearFilters();
      this.searchTerm = text;
      this.applyFilters();
      this.cdr.markForCheck();
    });

    this.keyboard.focusSearch$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.filterBar?.focusSearch());

    this.keyboard.escape$
      .pipe(takeUntilDestroyed(this.destroyRef))
      // Escape that closes a dialog (such as the filters sheet) must not also clear the filters.
      .subscribe(() => {
        if (this.dialog.openDialogs.length === 0) this.clearFilters();
      });
  }

  refresh() {
    this.loading.set(true);
    try {
      this.rows = this.db.queryByUser<InventoryItem>('inventory');
      this.loadIngredientNames();
      this.applyFilters();
      this.newAccount.set(this.rows.length === 0 && this.samples.isNewAccount());
      this.hasSamples.set(this.samples.hasSamples());
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('inventory.failedLoad'));
      this.rows = [];
      this.filteredRows = [];
    } finally {
      this.loading.set(false);
    }
  }

  private loadIngredientNames() {
    const ids = [...new Set(this.rows.map(r => r.ingredientId))];
    if (ids.length === 0) {
      this.ingredientNames = new Map();
      return;
    }
    try {
      const ingredients = this.db.getIngredientsByIds(ids);
      this.ingredientNames = new Map(ingredients.map(i => [i.id, i.name]));
    } catch {
      this.ingredientNames = new Map();
    }
  }

  getIngredientName(id: string): string {
    return this.ingredientNames.get(id) ?? id;
  }

  getExpiryStatus(expiry?: string): 'expired' | 'warning' | 'ok' | null {
    if (!expiry) return null;
    const days = this.daysUntil(expiry);
    if (days < 0) return 'expired';
    if (days <= 7) return 'warning';
    return 'ok';
  }

  /**
   * Status is never shown by colour alone (U9): each state has its own icon,
   * and expired or soon items say so in words. Items that are fine keep a
   * neutral chip with the date.
   */
  getExpiryIcon(expiry?: string): string {
    const status = this.getExpiryStatus(expiry);
    return status === 'expired' ? 'error' : status === 'warning' ? 'schedule' : 'event';
  }

  /** Translation key and params for the chip text; null means show the date itself. */
  getExpiryLabel(expiry?: string): { key: string; params?: Record<string, number> } | null {
    if (!expiry) return null;
    const days = this.daysUntil(expiry);
    if (days < 0) return { key: 'inventory.expired' };
    if (days === 0) return { key: 'inventory.expiresToday' };
    if (days === 1) return { key: 'inventory.expiresInOneDay' };
    if (days <= 7) return { key: 'inventory.expiresInDays', params: { days } };
    return null;
  }

  private daysUntil(expiry: string): number {
    return daysUntilExpiry(expiry);
  }

  getLocationIcon(location?: string): string {
    const icons: Record<string, string> = {
      fridge: 'kitchen',
      freezer: 'ac_unit',
      pantry: 'shelves',
      other: 'inventory_2',
    };
    return icons[location ?? 'other'] ?? 'inventory_2';
  }

  isLowStock(item: InventoryItem): boolean {
    return item.quantity <= item.minRestock;
  }

  applyFilters() {
    // The filters can be changed from the filters sheet, which renders in an
    // overlay outside this view (and the app shell is OnPush), so mark this
    // view for checking or the list and the Filters count stay stale.
    this.cdr.markForCheck();
    let filtered = [...this.rows];

    // Search by resolved name or barcode
    if (this.searchTerm) {
      const term = this.searchTerm.toLowerCase();
      filtered = filtered.filter(
        item =>
          this.getIngredientName(item.ingredientId).toLowerCase().includes(term) ||
          item.barcode?.toLowerCase().includes(term)
      );
    }

    // Location filter
    if (this.locationFilter) {
      filtered = filtered.filter(item => item.location === this.locationFilter);
    }

    // Expiry filter
    if (this.expiringFilter !== 'all') {
      filtered = filtered.filter(item => {
        if (!item.expiry) return false;
        const daysUntil = daysUntilExpiry(item.expiry);

        switch (this.expiringFilter) {
          case 'expired':
            return daysUntil < 0;
          case 'week':
            return daysUntil >= 0 && daysUntil <= 7;
          case 'month':
            return daysUntil >= 0 && daysUntil <= 30;
          default:
            return true;
        }
      });
    }

    // Sort
    filtered.sort((a, b) => {
      let aVal: any = a[this.sortColumn as keyof InventoryItem];
      let bVal: any = b[this.sortColumn as keyof InventoryItem];

      if (aVal == null && bVal == null) return 0;
      if (aVal == null) return 1;
      if (bVal == null) return -1;

      if (this.sortColumn === 'expiry') {
        aVal = new Date(aVal).getTime();
        bVal = new Date(bVal).getTime();
      }

      const comparison = aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
      return this.sortDirection === 'asc' ? comparison : -comparison;
    });

    this.filteredRows = filtered;
  }

  onSortChange(column: string) {
    if (this.sortColumn === column) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortColumn = column;
      this.sortDirection = 'asc';
    }
    this.applyFilters();
  }

  toggleSortDirection() {
    this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    this.applyFilters();
  }

  clearFilters() {
    this.searchTerm = '';
    this.locationFilter = null;
    this.expiringFilter = 'all';
    this.applyFilters();
  }

  get expiringCount(): number {
    // Same rule as the "soon" chip: today up to 7 days ahead.
    return this.rows.filter(item => this.getExpiryStatus(item.expiry) === 'warning').length;
  }

  get activeFilterCount(): number {
    let count = 0;
    if (this.locationFilter) count++;
    if (this.expiringFilter !== 'all') count++;
    return count;
  }

  /** FAB menu actions. Runs inside the click, so the file picker keeps its user gesture. */
  onFabAction(id: string): void {
    if (id === 'add') this.add();
    else if (id === 'scan-barcode') this.scanAndAdd();
    else if (id === 'scan-expiry') this.ocrInput?.nativeElement.click();
    else if (id === 'import-receipt') this.importReceipt();
  }

  /**
   * The pressed button goes away with the samples, or with the guide. Focus what replaced it: the notice
   * at the top of the list, or the guide's title. That also brings it into view on a phone.
   */
  focusAfterSamples(): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('[data-sample-focus]')?.focus(), {
      injector: this.injector,
    });
  }

  add() {
    this.dialog
      .open(InventoryEditDialog, { data: null })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => ok && this.refresh());
  }

  async openSharedReceipt(): Promise<void> {
    const result = await this.sharedInbox.take();
    if (this.destroyRef.destroyed || !result) return;
    if ('error' in result) {
      const keys = {
        unsupported: 'receiptImport.shareUnsupported',
        size: 'receiptImport.invalidFileSize',
        expired: 'receiptImport.shareExpired',
        failed: 'receiptImport.shareFailed',
      };
      this.snackbar.warning(this.transloco.translate(keys[result.error]));
      return;
    }
    this.importReceipt(result.receipt);
  }

  importReceipt(data?: SharedReceipt): void {
    this.dialog
      .open(ReceiptImportDialog, { width: '640px', maxWidth: '95vw', ...(data ? { data } : {}) })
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
        // Something the user has already: open it, instead of a new item that could not be saved with the same code.
        const known = this.rows.filter(row => row.barcode === code);
        const existing = known.find(row => this.db.canModify(row)) ?? known[0];
        if (existing) {
          this.edit(existing);
          return;
        }
        this.dialog
          .open(InventoryEditDialog, { data: { barcode: code } as any })
          .afterClosed()
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe(ok => ok && this.refresh());
      });
  }

  async onOcrFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.snackbar.info(this.transloco.translate('inventory.extractingExpiry'));
    try {
      const iso = await this.ocr.extractExpiry(file);
      if (!iso) this.snackbar.warning(this.transloco.translate('inventory.noDateFound'));
      this.dialog
        .open(InventoryEditDialog, { data: { expiry: iso ?? '' } as any })
        .afterClosed()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(ok => ok && this.refresh());
    } catch (err) {
      this.errorHandler.handle(err, this.transloco.translate('inventory.failedExtractExpiry'));
    }
  }

  edit(row: InventoryItem) {
    if (!this.db.canModify(row)) {
      this.snackbar.info(this.transloco.translate('errors.sharedRowReadOnly'));
      return;
    }
    this.dialog
      .open(InventoryEditDialog, { data: row })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => ok && this.refresh());
  }

  remove(row: InventoryItem) {
    if (!this.db.canModify(row)) {
      this.snackbar.info(this.transloco.translate('errors.sharedRowReadOnly'));
      return;
    }
    this.dialog
      .open(ConfirmDialog, {
        data: {
          title: this.transloco.translate('inventory.deleteTitle'),
          message: this.transloco.translate('inventory.confirmDeleteItem'),
          confirmColor: 'warn',
          icon: 'delete',
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => {
        if (!ok) return;
        try {
          this.db.softDelete('inventory', row.id);
          this.dataEvents.emit('inventory', 'delete', row.id);
          this.snackbar.success(this.transloco.translate('inventory.itemDeleted'));
          this.refresh();
        } catch (error) {
          this.errorHandler.handle(error, this.transloco.translate('inventory.failedDeleteItem'));
        }
      });
  }
}

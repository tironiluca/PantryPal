import { Component, Inject, inject, DestroyRef, OnInit, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';

import { FormsModule, NgModel } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  MatAutocompleteModule,
  MatAutocompleteSelectedEvent,
} from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepicker, MatDatepickerInput, MatDatepickerToggle } from '@angular/material/datepicker';
import { provideDatepickerIntl } from '../../../core/services/transloco-datepicker-intl';
import { PhoneDatepickerDirective } from '../../../shared/directives/phone-datepicker.directive';
import { DateAdapter, MAT_DATE_FORMATS, MatDateFormats } from '@angular/material/core';
import { MatIconModule } from '@angular/material/icon';
import { MatDividerModule } from '@angular/material/divider';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { DbService } from '../../../core/services/db.service';
import { DataEventsService } from '../../../core/services/data-events.service';
import { OcrService } from '../../../core/services/ocr.service';
import { ProductsService } from '../../../core/services/products.service';
import { NutritionService } from '../../../core/services/nutrition.service';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { InventoryItem } from '../../../core/models/inventory.model';
import { expiryDay, toLocalDateString } from '../../../core/utils/expiry';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { BarcodeScannerDialog } from '../barcode-scanner.dialog';
import { LabelDialog, LabelDialogData } from '../label/label.dialog';
import { PluralService } from '../../../core/services/plural.service';
import { isLabelCode, isProductBarcode, newLabelCode } from '../../../core/utils/item-code';

@Component({
  standalone: true,
  selector: 'pp-inventory-edit-dialog',
  imports: [
    FormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatDatepicker,
    MatDatepickerInput,
    MatDatepickerToggle,
    PhoneDatepickerDirective,
    MatIconModule,
    MatDividerModule,
    TranslocoModule,
  ],
  // Material's datepicker labels are English-only; these follow the app language.
  providers: [provideDatepickerIntl()],
  templateUrl: './inventory-edit.dialog.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./inventory-edit.dialog.scss'],
})
export class InventoryEditDialog implements OnInit {
  private ocr = inject(OcrService);
  private dialog = inject(MatDialog);
  private products = inject(ProductsService);
  private db = inject(DbService);
  private dataEvents = inject(DataEventsService);
  private errorHandler = inject(ErrorHandlerService);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private nutritionService = inject(NutritionService);
  private plural = inject(PluralService);
  private destroyRef = inject(DestroyRef);
  private dateAdapter = inject<DateAdapter<Date>>(DateAdapter);
  private dateFormats = inject<MatDateFormats>(MAT_DATE_FORMATS);

  @ViewChild('expiryModel') private expiryModel?: NgModel;

  model: any = {
    id: '',
    ingredientId: '',
    quantity: 1,
    unit: 'pcs',
    minRestock: 1,
    expiry: '',
  };

  // Autocomplete state for ingredient picker. Suggestions stay empty until the
  // user types (or presses Arrow Down): the field is focused when the sheet opens,
  // and a list opened on focus made the first Escape close the list instead of
  // the sheet (U5).
  allIngredients: { id: string; name: string }[] = [];
  filteredIngredients: { id: string; name: string }[] = [];
  ingredientSearch = '';

  /**
   * The datepicker's value. `model.expiry` keeps the stored `YYYY-MM-DD` string;
   * the two are converted with local-date helpers, never `toISOString()`, which
   * would move the day east of UTC.
   */
  expiryDate: Date | null = null;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: InventoryItem | null,
    private ref: MatDialogRef<InventoryEditDialog>
  ) {
    if (data) this.model = { ...data };
    this.expiryDate = this.model.expiry ? expiryDay(this.model.expiry) : null;
  }

  ngOnInit(): void {
    // Load ingredient list for autocomplete
    try {
      this.allIngredients = this.db.getAvailableIngredients()
        .map(({ id, name }) => ({ id, name }));
    } catch {
      this.allIngredients = [];
    }

    // Pre-populate display value from current ingredientId
    if (this.model.ingredientId) {
      const found = this.allIngredients.find(i => i.id === this.model.ingredientId);
      this.ingredientSearch = found?.name ?? this.model.ingredientId;
    }

    // Auto-fetch product info when dialog is opened with a pre-scanned barcode
    if (this.model.barcode && !this.model.id) {
      this.lookUpBarcode();
    }
  }

  filterIngredients(search: string | { id: string; name: string }) {
    // Picking a suggestion puts the option itself in the model; onIngredientSelected() handles that.
    if (typeof search !== 'string') return;
    const term = search.toLowerCase();
    this.filteredIngredients = term.trim() ? this.matchIngredients(term) : [];
    // Treat free-form text as ingredientId fallback
    const exact = this.allIngredients.find(i => i.name.toLowerCase() === term);
    this.model.ingredientId = exact ? exact.id : search;
  }

  /** Arrow Down opens the list on demand, even before anything is typed. */
  showIngredientSuggestions() {
    if (this.filteredIngredients.length === 0) {
      const term = typeof this.ingredientSearch === 'string' ? this.ingredientSearch.toLowerCase() : '';
      this.filteredIngredients = this.matchIngredients(term);
    }
  }

  private matchIngredients(term: string) {
    return this.allIngredients.filter(i => i.name.toLowerCase().includes(term)).slice(0, 8);
  }

  /** A sample date in the active locale's format, shown as the expiry placeholder. */
  expiryExample(): string {
    const lastDay = new Date(new Date().getFullYear(), 11, 31);
    return this.dateAdapter.format(lastDay, this.dateFormats.display.dateInput);
  }

  onIngredientSelected(event: MatAutocompleteSelectedEvent) {
    const ing = event.option.value as { id: string; name: string };
    this.model.ingredientId = ing.id;
    this.ingredientSearch = ing.name;
  }

  displayIngredient = (ing: { id: string; name: string } | string): string => {
    if (!ing) return '';
    if (typeof ing === 'string') return ing;
    return ing.name;
  };

  save() {
    try {
      if (this.expiryModel?.hasError('matDatepickerParse')) {
        this.snackbar.error(this.transloco.translate('inventory.invalidExpiry'));
        return;
      }

      if (!this.model.ingredientId || !this.model.ingredientId.trim()) {
        this.snackbar.error(this.transloco.translate('inventory.enterIngredientName'));
        return;
      }

      if (this.model.quantity <= 0) {
        this.snackbar.error(this.transloco.translate('inventory.quantityMustBePositive'));
        return;
      }

      if (this.model.minRestock < 0) {
        this.snackbar.error(this.transloco.translate('inventory.minRestockNegative'));
        return;
      }

      if (this.barcodeTaken()) {
        this.snackbar.error(this.transloco.translate('inventory.barcodeAlreadyInUse'));
        return;
      }

      const now = new Date().toISOString();
      const hasExpiry = this.expiryDate && !isNaN(this.expiryDate.getTime());
      this.model.expiry = hasExpiry ? toLocalDateString(this.expiryDate!) : null;

      if (!this.model.id) {
        this.model.id = `inv-${crypto.randomUUID()}`;
        this.db.createInventoryItem({
          id: this.model.id,
          ingredientId: this.model.ingredientId,
          quantity: +this.model.quantity,
          unit: this.model.unit,
          minRestock: +this.model.minRestock,
          expiry: this.model.expiry || null,
          location: this.model.location || null,
          barcode: this.model.barcode || null,
          createdAt: now,
          updatedAt: now,
        });
        this.snackbar.success(this.transloco.translate('inventory.itemAdded'));
        this.dataEvents.emit('inventory', 'create', this.model.id);
      } else {
        this.db.updateInventoryItemDetails(this.model.id, {
          ingredientId: this.model.ingredientId,
          quantity: +this.model.quantity,
          unit: this.model.unit,
          minRestock: +this.model.minRestock,
          expiry: this.model.expiry || null,
          location: this.model.location || null,
          barcode: this.model.barcode || null,
          updatedAt: now,
        });
        this.snackbar.success(this.transloco.translate('inventory.itemUpdated'));
        this.dataEvents.emit('inventory', 'update', this.model.id);
      }
      this.ref.close(true);
    } catch (error) {
      if (String(error).toLowerCase().includes('unique')) {
        this.snackbar.error(this.transloco.translate('inventory.barcodeAlreadyInUse'));
        return;
      }
      this.errorHandler.handle(error, this.transloco.translate('inventory.failedSaveItem'));
    }
  }

  close() {
    this.ref.close(false);
  }

  async onFile(ev: any) {
    try {
      const f = ev.target?.files?.[0];
      if (!f) return;

      this.snackbar.info(this.transloco.translate('inventory.extractingExpiry'));
      const iso = await this.ocr.extractExpiry(f);

      if (iso) {
        this.model.expiry = iso;
        this.expiryDate = expiryDay(iso);
        this.snackbar.success(this.transloco.translate('inventory.expiryExtracted'));
      } else {
        this.snackbar.warning(this.transloco.translate('inventory.expiryNotDetected'));
      }
    } catch (error) {
      this.errorHandler.handleWithMessage(
        error,
        this.transloco.translate('inventory.failedExtractExpiry'),
        'OCR'
      );
    }
  }

  scanBarcode() {
    const ref = this.dialog.open(BarcodeScannerDialog, {
      width: '95vw',
      maxWidth: '450px',
    });

    ref.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(code => {
      if (code) {
        this.model.barcode = code;
        this.lookUpBarcode();
      }
    });
  }

  /** Whether the barcode can be in the product database. A label's own code never is. */
  get isProductBarcode(): boolean {
    return isProductBarcode(this.model.barcode);
  }

  private lookUpBarcode() {
    if (this.barcodeTaken()) {
      this.snackbar.error(this.transloco.translate('inventory.barcodeAlreadyInUse'));
      return;
    }
    if (isLabelCode(this.model.barcode)) {
      this.snackbar.info(this.transloco.translate('label.unused'));
      return;
    }
    this.snackbar.info(this.transloco.translate('inventory.fetchingProduct'));
    this.doFetchProduct();
  }

  /** Whether another item has this barcode. */
  private barcodeTaken(): boolean {
    return (
      !!this.model.barcode &&
      this.db.queryByUser('inventory', 'barcode = ? AND id != ?', [this.model.barcode, this.model.id || '']).length > 0
    );
  }

  /** What the item is called on its label: the text in the name field. */
  get labelName(): string {
    return this.displayIngredient(this.ingredientSearch).trim();
  }

  /** Show a label to print. An item without a barcode gets a code of its own (F8). */
  openLabel() {
    const saved = this.data?.id ? this.data.barcode : null;
    this.model.barcode ||= newLabelCode();
    const details = [];
    if (+this.model.quantity > 0) details.push(this.plural.quantity(+this.model.quantity, this.model.unit));
    if (this.expiryDate && !isNaN(this.expiryDate.getTime())) {
      const date = this.dateAdapter.format(this.expiryDate, this.dateFormats.display.dateInput);
      details.push(this.transloco.translate('label.useBy', { date }));
    }
    const data: LabelDialogData = {
      label: { name: this.labelName, code: this.model.barcode, details },
      unsaved: this.model.barcode !== saved,
    };
    this.dialog.open(LabelDialog, { data, maxWidth: '420px' });
  }

  async fetchProduct() {
    if (!this.model.barcode) {
      this.snackbar.warning(this.transloco.translate('inventory.enterOrScanBarcode'));
      return;
    }
    this.snackbar.info(this.transloco.translate('inventory.fetchingProduct'));
    this.doFetchProduct();
  }

  private doFetchProduct() {
    this.products
      .byBarcode(this.model.barcode)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        catchError(error => {
          this.errorHandler.handleWithMessage(
            error,
            this.transloco.translate('inventory.failedFetchProduct'),
            'Product fetch'
          );
          return of(null);
        })
      )
      .subscribe((res: any) => {
        if (!res || res.status !== 1) {
          this.snackbar.info(this.transloco.translate('inventory.productNotFound'));
          return;
        }

        const product = res.product;
        const name = product?.product_name || product?.generic_name;

        // Only fill ingredientId if currently empty
        if (name && !this.model.ingredientId) {
          // Try to match existing ingredient by name
          const term = name.toLowerCase();
          const match = this.allIngredients.find(i => i.name.toLowerCase() === term);
          if (match) {
            this.model.ingredientId = match.id;
            this.ingredientSearch = match.name;
          } else {
            const slug = name.toLowerCase().replace(/\s+/g, '-').slice(0, 30);
            this.model.ingredientId = slug;
            this.ingredientSearch = name;
          }
          this.snackbar.success(this.transloco.translate('inventory.productLoaded'));
        } else if (name) {
          this.snackbar.info(this.transloco.translate('inventory.productFoundIngredientSet'));
        } else {
          this.snackbar.warning(this.transloco.translate('inventory.productFoundNoName'));
        }

        // Autofill nutrition data if available from Open Food Facts
        if (this.model.ingredientId && product?.nutriments) {
          const n = product.nutriments;
          const kcal = n['energy-kcal_100g'] || n['energy-kcal'] || 0;
          if (kcal > 0) {
            try {
              this.nutritionService.updateIngredientNutrition(this.model.ingredientId, {
                energyKcal: kcal,
                proteinG: n.proteins_100g || n.proteins || 0,
                carbsG: n.carbohydrates_100g || n.carbohydrates || 0,
                fatG: n.fat_100g || n.fat || 0,
                fiberG: n.fiber_100g || n.fiber,
                sugarG: n.sugars_100g || n.sugars,
                sodiumMg: (n.sodium_100g || n.sodium || 0) * 1000,
              });
            } catch {
              // Ingredient may not exist in DB yet; nutrition will be set when ingredient is created
            }
          }
        }
      });
  }
}

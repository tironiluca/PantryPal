import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of, Subject, throwError } from 'rxjs';
import { DataEventsService } from '../../../core/services/data-events.service';
import { DbService } from '../../../core/services/db.service';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { provideLocaleDateAdapter } from '../../../core/services/locale-date-adapter';
import { NutritionService } from '../../../core/services/nutrition.service';
import { OcrService } from '../../../core/services/ocr.service';
import { ProductsService } from '../../../core/services/products.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { translocoTesting } from '../../../../testing/transloco-testing';
import { BarcodeScannerDialog } from '../barcode-scanner.dialog';
import { InventoryEditDialog } from './inventory-edit.dialog';

// The form as a user sees it: the real template and Material controls, with the services mocked.
// inventory-edit.dialog.spec.ts covers the save rules on their own.
describe('InventoryEditDialog form', () => {
  const INGREDIENTS = [
    { id: 'ing-milk', name: 'Milk', categoryId: null, category: null },
    { id: 'ing-rice', name: 'Rice', categoryId: null, category: null },
  ];

  function render(options: { data?: object | null; product?: unknown; ingredients?: () => typeof INGREDIENTS } = {}) {
    const mocks = {
      db: {
        getAvailableIngredients: vi.fn(options.ingredients ?? (() => INGREDIENTS)),
        queryByUser: vi.fn(() => []),
        createInventoryItem: vi.fn(),
        updateInventoryItemDetails: vi.fn(),
      },
      products: { byBarcode: vi.fn(() => (options.product instanceof Subject ? options.product : of(options.product ?? null))) },
      snackbar: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
      errors: { handle: vi.fn(), handleWithMessage: vi.fn() },
      nutrition: { updateIngredientNutrition: vi.fn() },
      ocr: { extractExpiry: vi.fn() },
      events: { emit: vi.fn() },
      ref: { close: vi.fn() },
      dialog: { open: vi.fn() },
      angularErrors: { handleError: vi.fn() },
    };
    TestBed.configureTestingModule({
      imports: [InventoryEditDialog, NoopAnimationsModule, MatIconTestingModule, translocoTesting()],
      rethrowApplicationErrors: false,
      providers: [
        provideLocaleDateAdapter(),
        { provide: MAT_DIALOG_DATA, useValue: options.data ?? null },
        { provide: MatDialogRef, useValue: mocks.ref },
        { provide: DbService, useValue: mocks.db },
        { provide: ProductsService, useValue: mocks.products },
        { provide: SnackbarService, useValue: mocks.snackbar },
        { provide: ErrorHandlerService, useValue: mocks.errors },
        { provide: NutritionService, useValue: mocks.nutrition },
        { provide: OcrService, useValue: mocks.ocr },
        { provide: DataEventsService, useValue: mocks.events },
        { provide: ErrorHandler, useValue: mocks.angularErrors },
      ],
    });
    // MatDialogModule, imported by the component, provides its own MatDialog.
    TestBed.overrideProvider(MatDialog, { useValue: mocks.dialog });
    const fixture = TestBed.createComponent(InventoryEditDialog);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const button = (text: string) => [...el.querySelectorAll('button')].find(b => b.textContent?.includes(text))!;
    const ingredientInput = () => el.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    return { fixture, component: fixture.componentInstance, el, button, ingredientInput, ...mocks };
  }

  const product = (over: object = {}, nutriments?: object) => ({ status: 1, product: { product_name: 'Oat drink', nutriments, ...over } });

  describe('ingredient', () => {
    it('saves the ingredient picked from the suggestions', async () => {
      const f = render();
      await f.fixture.whenStable();
      const input = f.ingredientInput();
      input.dispatchEvent(new Event('focusin'));
      input.value = 'mil';
      input.dispatchEvent(new Event('input'));
      f.fixture.detectChanges();
      const options = [...document.querySelectorAll<HTMLElement>('mat-option')];
      expect(options.map(o => o.textContent?.trim())).toEqual(['Milk']);
      options[0].click();
      f.fixture.detectChanges();
      await f.fixture.whenStable();

      expect(input.value).toBe('Milk');
      expect(f.angularErrors.handleError).not.toHaveBeenCalled();
      f.button('Save').click();
      expect(f.db.createInventoryItem).toHaveBeenCalledWith(expect.objectContaining({ ingredientId: 'ing-milk', quantity: 1, unit: 'pcs' }));
      expect(f.ref.close).toHaveBeenCalledWith(true);
    });

    it('shows the name of an existing item\'s ingredient, or its id when the ingredient is gone', async () => {
      const known = render({ data: { id: 'inv-1', ingredientId: 'ing-rice', quantity: 2, unit: 'kg', minRestock: 1 } });
      await known.fixture.whenStable();
      expect(known.ingredientInput().value).toBe('Rice');
      expect(known.el.querySelector('h2')?.textContent).toContain('Edit');

      TestBed.resetTestingModule();
      const gone = render({ data: { id: 'inv-2', ingredientId: 'old-id', quantity: 2, unit: 'kg', minRestock: 1 } });
      await gone.fixture.whenStable();
      expect(gone.ingredientInput().value).toBe('old-id');
    });

    it('still opens when the ingredient list cannot be read', () => {
      const f = render({ ingredients: () => { throw new Error('no database'); } });
      expect(f.component.allIngredients).toEqual([]);
      expect(f.el.querySelector('h2')?.textContent).toContain('Add');
    });
  });

  it('closes without saving on Cancel', () => {
    const f = render();
    f.button('Cancel').click();
    expect(f.ref.close).toHaveBeenCalledWith(false);
    expect(f.db.createInventoryItem).not.toHaveBeenCalled();
  });

  describe('barcode lookup', () => {
    it('looks a scanned barcode up as soon as the form opens', () => {
      const f = render({ data: { barcode: '800123', quantity: 1, unit: 'pcs', minRestock: 1 }, product: product() });
      expect(f.products.byBarcode).toHaveBeenCalledWith('800123');
      expect(f.component.ingredientSearch).toBe('Oat drink');
      expect(f.component.model.ingredientId).toBe('oat-drink');
      expect(f.snackbar.success).toHaveBeenCalledTimes(1);
    });

    it('does not look up the barcode of an item that is being edited', () => {
      const f = render({ data: { id: 'inv-1', ingredientId: 'ing-milk', barcode: '800123', quantity: 1, unit: 'pcs', minRestock: 1 } });
      expect(f.products.byBarcode).not.toHaveBeenCalled();
    });

    it('uses the pantry\'s own ingredient when the product has the same name', () => {
      const f = render({ data: { barcode: '1' }, product: product({ product_name: 'MILK' }) });
      expect(f.component.model.ingredientId).toBe('ing-milk');
      expect(f.component.ingredientSearch).toBe('Milk');
    });

    it('keeps an ingredient the user already chose', () => {
      const f = render({ product: product() });
      f.component.model.ingredientId = 'ing-rice';
      f.component.model.barcode = '1';
      void f.component.fetchProduct();
      expect(f.component.model.ingredientId).toBe('ing-rice');
      expect(f.snackbar.success).not.toHaveBeenCalled();
    });

    it.each([
      ['an unknown product', { status: 0 }, 'info', 'Product not found'],
      ['a product without a name', product({ product_name: '' }), 'warning', 'name'],
    ] as const)('says so for %s', (_, response, level, text) => {
      const f = render({ data: { barcode: '1' }, product: response });
      expect(f.snackbar[level]).toHaveBeenCalledWith(expect.stringContaining(text));
      expect(f.component.model.ingredientId).toBeFalsy();
    });

    it('reports a failed lookup and leaves the form usable', () => {
      const f = render();
      f.products.byBarcode.mockReturnValue(throwError(() => new Error('offline')));
      f.component.model.barcode = '1';
      void f.component.fetchProduct();
      expect(f.errors.handleWithMessage).toHaveBeenCalledWith(expect.any(Error), expect.any(String), 'Product fetch');
      expect(f.ref.close).not.toHaveBeenCalled();
    });

    it('asks for a barcode when there is none to look up', () => {
      const f = render();
      void f.component.fetchProduct();
      expect(f.snackbar.warning).toHaveBeenCalledTimes(1);
      expect(f.products.byBarcode).not.toHaveBeenCalled();
    });

    it('ignores an answer that arrives after the form has closed', () => {
      const answer = new Subject<unknown>();
      const f = render({ data: { barcode: '1' }, product: answer });
      f.fixture.destroy();
      answer.next(product());
      expect(f.snackbar.success).not.toHaveBeenCalled();
    });

    it('stores the product\'s nutrition per 100 g, with sodium in mg', () => {
      const f = render({
        data: { barcode: '1' },
        product: product({ product_name: 'Milk' }, { 'energy-kcal_100g': 64, proteins_100g: 3.3, carbohydrates_100g: 4.8, fat_100g: 3.6, fiber_100g: 0, sugars_100g: 4.8, sodium_100g: 0.05 }),
      });
      expect(f.nutrition.updateIngredientNutrition).toHaveBeenCalledWith('ing-milk', {
        energyKcal: 64, proteinG: 3.3, carbsG: 4.8, fatG: 3.6, fiberG: undefined, sugarG: 4.8, sodiumMg: 50,
      });
    });

    it('skips nutrition without energy, and survives an ingredient that is not saved yet', () => {
      const none = render({ data: { barcode: '1' }, product: product({}, { proteins_100g: 3 }) });
      expect(none.nutrition.updateIngredientNutrition).not.toHaveBeenCalled();

      TestBed.resetTestingModule();
      const f = render({ product: product({}, { 'energy-kcal': 40 }) });
      f.nutrition.updateIngredientNutrition.mockImplementation(() => { throw new Error('not found'); });
      f.component.model.barcode = '1';
      void f.component.fetchProduct();
      expect(f.nutrition.updateIngredientNutrition).toHaveBeenCalledTimes(1);
      expect(f.errors.handleWithMessage).not.toHaveBeenCalled();
    });
  });

  describe('scanner', () => {
    it('looks up the code the scanner returns, and does nothing when it is cancelled', () => {
      const f = render({ product: product() });
      f.dialog.open.mockReturnValueOnce({ afterClosed: () => of(undefined) });
      f.button('Scan').click();
      expect(f.dialog.open).toHaveBeenCalledWith(BarcodeScannerDialog, expect.anything());
      expect(f.products.byBarcode).not.toHaveBeenCalled();

      f.dialog.open.mockReturnValueOnce({ afterClosed: () => of('800123') });
      f.button('Scan').click();
      expect(f.products.byBarcode).toHaveBeenCalledWith('800123');
    });
  });

  describe('label photo', () => {
    const pick = (file?: File) => ({ target: { files: file ? [file] : [] } });
    const photo = new File([''], 'label.jpg');

    it('says when no date was found, and keeps the date already entered', async () => {
      const f = render({ data: { id: 'inv-1', ingredientId: 'ing-milk', expiry: '2026-12-31', quantity: 1, unit: 'pcs', minRestock: 1 } });
      f.ocr.extractExpiry.mockResolvedValue(null);
      await f.component.onFile(pick(photo));
      expect(f.snackbar.warning).toHaveBeenCalledTimes(1);
      expect(f.component.expiryDate).toEqual(new Date(2026, 11, 31));
    });

    it('reports a photo that could not be read', async () => {
      const f = render();
      f.ocr.extractExpiry.mockRejectedValue(new Error('worker failed'));
      await f.component.onFile(pick(photo));
      expect(f.errors.handleWithMessage).toHaveBeenCalledWith(expect.any(Error), expect.any(String), 'OCR');
    });

    it('does nothing when the file picker is cancelled', async () => {
      const f = render();
      await f.component.onFile(pick());
      expect(f.ocr.extractExpiry).not.toHaveBeenCalled();
      expect(f.snackbar.info).not.toHaveBeenCalled();
    });
  });
});

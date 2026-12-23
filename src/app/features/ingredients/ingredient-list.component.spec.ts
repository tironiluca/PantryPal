import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { of, Subject, throwError } from 'rxjs';
import { IngredientListComponent } from './ingredient-list.component';
import { DbService } from '../../core/services/db.service';
import { ProductsService } from '../../core/services/products.service';
import { ErrorHandlerService } from '../../core/services/error-handler.service';
import { DataEventsService } from '../../core/services/data-events.service';
import { KeyboardService } from '../../core/services/keyboard.service';
import { translocoTesting } from '../../../testing/transloco-testing';

describe('IngredientListComponent', () => {
  let fixture: ComponentFixture<IngredientListComponent>;
  let component: IngredientListComponent;
  let dialogSpy: { open: ReturnType<typeof vi.fn> };
  let productsSpy: { byBarcode: ReturnType<typeof vi.fn> };
  const search$ = new Subject<string>();
  let errorHandlerSpy: { handleWithMessage: ReturnType<typeof vi.fn> };
  let dbSpy: { queryByUser: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn>; canModify: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    dialogSpy = { open: vi.fn() };
    productsSpy = { byBarcode: vi.fn() };
    errorHandlerSpy = { handleWithMessage: vi.fn() };
    dbSpy = { queryByUser: vi.fn(() => []), query: vi.fn(() => []), canModify: vi.fn(() => true) };
    dialogSpy.open
      .mockReturnValueOnce({ afterClosed: () => of('0123456789012') })
      .mockReturnValueOnce({ afterClosed: () => of(false) });

    await TestBed.configureTestingModule({
      imports: [
        IngredientListComponent,
        MatIconTestingModule,
        translocoTesting(),
      ],
      providers: [
        { provide: ProductsService, useValue: productsSpy },
        { provide: ErrorHandlerService, useValue: errorHandlerSpy },
        { provide: DbService, useValue: dbSpy },
        {
          provide: KeyboardService,
          useValue: { addNew$: of(), focusSearch$: of(), escape$: of(), search$ },
        },
      ],
    })
      .overrideProvider(MatDialog, { useValue: dialogSpy })
      .compileComponents();

    fixture = TestBed.createComponent(IngredientListComponent);
    component = fixture.componentInstance;
  });

  it('applies a search that was spoken', () => {
    dbSpy.queryByUser.mockReturnValue([{ id: 'ing-1', name: 'Milk' }, { id: 'ing-2', name: 'Salt' }]);
    component.refresh();
    search$.next('salt');
    expect(component.searchTerm).toBe('salt');
    expect(component.filteredRows.map(r => r.id)).toEqual(['ing-2']);
  });

  it('reports failed barcode lookups and opens the fallback editor', () => {
    const lookupError = new Error('service unavailable');
    productsSpy.byBarcode.mockReturnValue(throwError(() => lookupError));

    component.scanAndAdd();

    expect(errorHandlerSpy.handleWithMessage).toHaveBeenCalledWith(
      lookupError,
      'Could not look up product',
      'Product lookup',
    );
    expect(dialogSpy.open).toHaveBeenCalledTimes(2);
  });

  it('reloads category names when categories change, e.g. after a sync', () => {
    dbSpy.queryByUser.mockReturnValue([{ id: 'ing-1', name: 'Milk', categoryId: 'cat-1' }]);
    dbSpy.query.mockReturnValue([{ id: 'cat-1', name: 'Dairy' }]);

    TestBed.inject(DataEventsService).emit('ingredient_categories', 'sync');

    expect(component.categoryNames.get('cat-1')).toBe('Dairy');
    expect(component.rows.map(r => r.name)).toEqual(['Milk']);
  });

  describe('the list', () => {
    const milk = { id: 'milk', name: 'Milk', categoryId: 'cat-1', userId: 'me' };
    const oats = { id: 'oats', name: 'Oats', categoryId: 'dairy', userId: 'me' };
    const closesWith = (value: unknown) => dialogSpy.open.mockReset().mockReturnValue({ afterClosed: () => of(value) });
    const names = () => [...fixture.nativeElement.querySelectorAll('.list-card__open')].map((b: HTMLElement) => b.textContent?.trim());
    const press = (name: string) => fixture.nativeElement.querySelector(`button[aria-label="${name}"]`).click();
    let snackbar: { info: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn> };

    beforeEach(() => {
      snackbar = { info: vi.fn(), success: vi.fn() };
      Object.assign(component, { snackbar });
      Object.assign(dbSpy, { softDelete: vi.fn() });
      Object.assign(errorHandlerSpy, { handle: vi.fn() });
      dbSpy.queryByUser.mockReturnValue([oats, milk]);
      dbSpy.query.mockReturnValue([{ id: 'cat-1', name: 'Dairy products' }]);
      component.refresh();
      fixture.detectChanges();
    });

    it('sorts by name and finds by name or category', () => {
      expect(names()).toEqual(['Milk', 'Oats']);
      component.searchTerm = 'products';
      component.applyFilters();
      expect(component.filteredRows.map(row => row.name)).toEqual(['Milk']);
      component.searchTerm = 'OAT';
      component.applyFilters();
      expect(component.filteredRows.map(row => row.name)).toEqual(['Oats']);
    });

    it('shows the id of a category it has no name for', () => {
      dbSpy.query.mockImplementation(() => { throw new Error('no such table'); });
      component.refresh();
      expect(component.getCategoryName('cat-1')).toBe('cat-1');
      expect(component.getCategoryName()).toBe('');
      expect(component.rows).toHaveLength(2);
    });

    it('is empty, with a message, when loading fails', () => {
      dbSpy.queryByUser.mockImplementation(() => { throw new Error('locked'); });
      component.refresh();
      expect(component.filteredRows).toEqual([]);
      expect(component.loading()).toBe(false);
      expect((errorHandlerSpy as any).handle).toHaveBeenCalled();
    });

    it('reloads after an ingredient was added or changed, not after a cancel', () => {
      const refresh = vi.spyOn(component, 'refresh');
      closesWith(false);
      component.add();
      press('Edit Milk');
      expect(dialogSpy.open).toHaveBeenLastCalledWith(expect.anything(), { data: milk });
      expect(refresh).not.toHaveBeenCalled();
      closesWith(true);
      component.add();
      press('Edit Milk');
      expect(refresh).toHaveBeenCalledTimes(2);
    });

    it('starts the form with the name of a scanned product', () => {
      closesWith('8001234567890');
      productsSpy.byBarcode.mockReturnValue(of({ status: 1, product: { generic_name: 'Oat flakes' } }));
      component.scanAndAdd();
      expect(dialogSpy.open).toHaveBeenLastCalledWith(expect.anything(), { data: { name: 'Oat flakes' } });

      closesWith(undefined);
      component.scanAndAdd();
      expect(dialogSpy.open).toHaveBeenCalledTimes(1);
    });

    it('deletes only after a yes', () => {
      const softDelete = (dbSpy as any).softDelete;
      closesWith(false);
      press('Delete Milk');
      expect(softDelete).not.toHaveBeenCalled();
      closesWith(true);
      press('Delete Milk');
      expect(softDelete).toHaveBeenCalledWith('ingredients', 'milk');
      expect(snackbar.success).toHaveBeenCalled();

      softDelete.mockImplementation(() => { throw new Error('locked'); });
      press('Delete Milk');
      expect((errorHandlerSpy as any).handle).toHaveBeenCalled();
    });

    it("says why a housemate's ingredient cannot be changed", () => {
      dialogSpy.open.mockReset();
      dbSpy.canModify.mockReturnValue(false);
      press('Edit Milk');
      press('Delete Milk');
      expect(snackbar.info).toHaveBeenCalledTimes(2);
      expect(dialogSpy.open).not.toHaveBeenCalled();
    });
  });
});

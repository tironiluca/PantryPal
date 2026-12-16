import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { of, throwError } from 'rxjs';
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
          useValue: { addNew$: of(), focusSearch$: of(), escape$: of() },
        },
      ],
    })
      .overrideProvider(MatDialog, { useValue: dialogSpy })
      .compileComponents();

    fixture = TestBed.createComponent(IngredientListComponent);
    component = fixture.componentInstance;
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
});
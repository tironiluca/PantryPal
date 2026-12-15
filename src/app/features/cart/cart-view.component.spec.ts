import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { of } from 'rxjs';
import { provideRouter } from '@angular/router';
import { toLocalDateString } from '../../core/utils/expiry';
import { CartViewComponent } from './cart-view.component';
import { DbService } from '../../core/services/db.service';
import { DataEventsService } from '../../core/services/data-events.service';

describe('CartViewComponent', () => {
  let fixture: ComponentFixture<CartViewComponent>;
  let component: CartViewComponent;
  let dbSpy: { queryByUser: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    dbSpy = { queryByUser: vi.fn() };
    dbSpy.queryByUser.mockImplementation((table: string) => table === 'ingredients'
      ? [{ id: 'flour', name: 'Flour' }, { id: 'milk', name: 'Milk' }]
      : [
          { ingredientId: 'flour', quantity: 500, unit: 'g', minRestock: 1, expiry: null },
          { ingredientId: 'flour', quantity: 0.25, unit: 'kg', minRestock: 1, expiry: null },
          { ingredientId: 'flour', quantity: 1, unit: 'l', minRestock: 2, expiry: null },
          { ingredientId: 'milk', quantity: 1, unit: 'l', minRestock: 2, expiry: '2020-01-01' },
        ]);

    await TestBed.configureTestingModule({
      imports: [
        CartViewComponent,
        MatIconTestingModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} }, translocoConfig: { availableLangs: ['en'], defaultLang: 'en' } }),
      ],
      providers: [
        provideRouter([]),
        { provide: DbService, useValue: dbSpy },
        { provide: DataEventsService, useValue: { on: vi.fn(() => of()) } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CartViewComponent);
    component = fixture.componentInstance;
    component.loadItems();
  });

  it('aggregates compatible units and reports the shortage in the target unit', () => {
    expect(component.items()).toContainEqual({
      ingredientId: 'flour',
      ingredientName: 'Flour',
      suggestedQty: 250,
      unit: 'g',
      reason: 'min-restock',
    });
  });

  it('keeps incompatible unit families as separate cart entries', () => {
    expect(component.items()).toContainEqual({
      ingredientId: 'flour',
      ingredientName: 'Flour',
      suggestedQty: 1,
      unit: 'l',
      reason: 'min-restock',
    });
  });

  it('adds an expired replacement without merging it into stock shortage', () => {
    expect(component.items()).toContainEqual({
      ingredientId: 'milk',
      ingredientName: 'Milk',
      suggestedQty: 1,
      unit: 'l',
      reason: 'expired-replacement',
    });
  });

  describe('empty states (U2)', () => {
    const inventoryOnly = (rows: unknown[]) =>
      dbSpy.queryByUser.mockImplementation((table: string) => (table === 'ingredients' ? [] : rows));

    it('says the pantry is empty, with a way to fill it, when there is no inventory at all', () => {
      inventoryOnly([]);
      component.loadItems();
      fixture.detectChanges();

      expect(component.pantryEmpty()).toBe(true);
      const empty: HTMLElement = fixture.nativeElement.querySelector('pp-empty-state');
      expect(empty.querySelector('h3')?.textContent).toContain('cart.pantryEmpty');
      expect(empty.querySelector('a')?.getAttribute('href')).toBe('/home/inventory');
    });

    it('says nothing is needed, without claiming an empty pantry, when stock is fine', () => {
      inventoryOnly([{ ingredientId: 'rice', quantity: 5, unit: 'kg', minRestock: 1, expiry: null }]);
      component.loadItems();
      fixture.detectChanges();

      expect(component.pantryEmpty()).toBe(false);
      expect(fixture.nativeElement.querySelector('pp-empty-state h3')?.textContent).toContain('cart.nothingToBuy');
      expect(fixture.nativeElement.querySelector('pp-empty-state a')).toBeNull();
    });
  });

  describe('expired replacements use local calendar days', () => {
    const day = (offset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      return toLocalDateString(d);
    };

    it('does not treat an item due today as expired', () => {
      dbSpy.queryByUser.mockImplementation((table: string) => (table === 'ingredients' ? [] : [
        { ingredientId: 'milk', quantity: 5, unit: 'l', minRestock: 1, expiry: day(0) },
      ]));
      component.loadItems();
      expect(component.items()).toEqual([]);
    });

    it('adds a replacement for an item that expired yesterday', () => {
      dbSpy.queryByUser.mockImplementation((table: string) => (table === 'ingredients' ? [] : [
        { ingredientId: 'milk', quantity: 5, unit: 'l', minRestock: 1, expiry: day(-1) },
      ]));
      component.loadItems();
      expect(component.items()).toEqual([
        expect.objectContaining({ ingredientId: 'milk', reason: 'expired-replacement' }),
      ]);
    });
  });
});

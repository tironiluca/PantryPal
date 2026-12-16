import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { of } from 'rxjs';
import { provideRouter } from '@angular/router';
import { toLocalDateString } from '../../core/utils/expiry';
import { CartViewComponent } from './cart-view.component';
import { DbService } from '../../core/services/db.service';
import { DataEventsService } from '../../core/services/data-events.service';
import { translocoTesting } from '../../../testing/transloco-testing';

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
        translocoTesting(),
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
      expect(empty.querySelector('h3')?.textContent).toContain('Your pantry is empty');
      expect(empty.querySelector('a')?.getAttribute('href')).toBe('/home/inventory');
    });

    it('says nothing is needed, without claiming an empty pantry, when stock is fine', () => {
      inventoryOnly([{ ingredientId: 'rice', quantity: 5, unit: 'kg', minRestock: 1, expiry: null }]);
      component.loadItems();
      fixture.detectChanges();

      expect(component.pantryEmpty()).toBe(false);
      expect(fixture.nativeElement.querySelector('pp-empty-state h3')?.textContent).toContain('Nothing to buy');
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

  describe('keyboard and screen readers (U8)', () => {
    const cards = () => Array.from(fixture.nativeElement.querySelectorAll('button.cart-card')) as HTMLButtonElement[];

    beforeEach(() => {
      dbSpy.queryByUser.mockImplementation((table: string) => table === 'ingredients'
        ? [{ id: 'milk', name: 'Milk' }]
        : [{ ingredientId: 'milk', quantity: 1, unit: 'l', minRestock: 2, expiry: null }]);
      component.loadItems();
      // Focus only moves within the document.
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
    });

    afterEach(() => fixture.nativeElement.remove());

    it('renders each item as a native checkbox button named after the item', () => {
      const [card] = cards();
      expect(card.getAttribute('type')).toBe('button');
      expect(card.getAttribute('role')).toBe('checkbox');
      expect(card.getAttribute('aria-checked')).toBe('false');
      expect(card.textContent).toContain('Milk');
    });

    it('leaves focus alone after a click or tap, so the page does not scroll to Bought', async () => {
      const [card] = cards();
      card.focus();
      card.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      fixture.detectChanges();
      await fixture.whenStable();

      expect(cards()[0].classList).toContain('checked');
      expect(document.activeElement).not.toBe(cards()[0]);
    });

    it('ticks an item off with the keyboard and keeps focus on it in the Bought group', async () => {
      cards()[0].focus();
      // Enter or Space on a button fires a click with detail 0.
      cards()[0].dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
      fixture.detectChanges();
      await fixture.whenStable();

      const [bought] = cards();
      expect(bought.classList).toContain('checked');
      expect(bought.getAttribute('aria-checked')).toBe('true');
      expect(document.activeElement).toBe(bought);
    });
  });
});

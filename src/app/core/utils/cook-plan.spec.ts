import { UnitConverterService } from '../services/unit-converter.service';
import { canCook, CookIngredient, CookStock, planCooking } from './cook-plan';

const units = new UnitConverterService();
const need = (quantity: number, unit: string): CookIngredient => ({
  ingredientId: 'i',
  name: 'Rice',
  quantity,
  unit,
});
const item = (quantity: number, unit: string, extra: Partial<CookStock> = {}): CookStock => ({
  id: 'a',
  quantity,
  unit,
  mine: true,
  ...extra,
});
const plan = (ingredient: CookIngredient, stock: CookStock[], times = 1) =>
  planCooking(
    [ingredient],
    () => stock,
    times,
    (q, from, to) => units.between(q, from, to)
  )[0];

describe('planCooking', () => {
  it('scales the recipe and converts to the unit of the item', () => {
    const line = plan(need(200, 'g'), [item(1, 'kg')], 1.5);
    expect(line).toEqual(expect.objectContaining({ needed: 300, have: 1000, status: 'enough' }));
    expect(line.takes).toEqual([{ id: 'a', take: 0.3, left: 0.7, unit: 'kg' }]);
  });

  it('uses what expires first, and items without a date last', () => {
    const stock = [
      item(5, 'pcs', { id: 'none' }),
      item(5, 'pcs', { id: 'late', expiry: '2026-02-01' }),
      item(1, 'pcs', { id: 'soon', expiry: '2026-01-05' }),
    ];
    expect(plan(need(7, 'pcs'), stock).takes.map(t => [t.id, t.left])).toEqual([
      ['soon', 0],
      ['late', 0],
      ['none', 4],
    ]);
  });

  it('takes what there is when it is not enough, never below zero', () => {
    const line = plan(need(2, 'l'), [item(1, 'L')]);
    expect(line).toEqual(expect.objectContaining({ status: 'short', have: 1 }));
    expect(line.takes).toEqual([{ id: 'a', take: 1, left: 0, unit: 'L' }]);
  });

  it("never takes a housemate's item, but counts it", () => {
    const stock = [
      item(5, 'pcs', { id: 'theirs', mine: false, expiry: '2026-01-01' }),
      item(2, 'pcs', { id: 'mine' }),
    ];
    expect(plan(need(2, 'pcs'), stock)).toEqual(
      expect.objectContaining({ status: 'enough', have: 7 })
    );
    const shared = plan(need(4, 'pcs'), stock);
    expect(shared.status).toBe('shared');
    expect(shared.takes).toEqual([{ id: 'mine', take: 2, left: 0, unit: 'pcs' }]);
  });

  it('leaves alone what it cannot compare, and says so', () => {
    expect(plan(need(3, 'pcs'), [item(500, 'g')])).toEqual(
      expect.objectContaining({
        status: 'units',
        takes: [],
        incomparable: [{ quantity: 500, unit: 'g' }],
      })
    );
    // A word from an import that the app does not know: the same word still compares.
    expect(plan(need(2, 'cloves'), [item(500, 'g')]).status).toBe('units');
    expect(plan(need(2, 'Cloves'), [item(6, 'cloves')]).takes).toEqual([
      { id: 'a', take: 2, left: 4, unit: 'cloves' },
    ]);
  });

  it('never compares two units it does not know', () => {
    for (const other of ['bunch', 'pcs', 'g', '']) {
      expect(units.between(1, 'cloves', other)).toBeNull();
      expect(units.between(1, other, 'cloves')).toBeNull();
    }
    expect(plan(need(1, 'cloves'), [item(3, 'bunch')])).toEqual(
      expect.objectContaining({ status: 'units', takes: [] })
    );
  });

  it('passes over items that are used up, which stay in the inventory at zero', () => {
    expect(plan(need(2, 'pcs'), [item(0, 'pcs')])).toEqual(
      expect.objectContaining({ status: 'none', have: 0, takes: [] })
    );
    expect(plan(need(2, 'pcs'), [item(0, 'g')])).toEqual(
      expect.objectContaining({ status: 'none', incomparable: [] })
    );
    const stock = [
      item(0, 'pcs', { id: 'empty', expiry: '2026-01-01' }),
      item(5, 'pcs', { id: 'full' }),
    ];
    expect(plan(need(2, 'pcs'), stock).takes).toEqual([
      { id: 'full', take: 2, left: 3, unit: 'pcs' },
    ]);
  });

  it('has nothing to take without an amount', () => {
    expect(plan(need(0, 'g'), [item(5, 'g')])).toEqual(
      expect.objectContaining({ status: 'free', takes: [] })
    );
  });

  it('leaves no crumbs from rounding', () => {
    // 1/3 cup three times, and 0.1 + 0.2.
    expect(plan(need(1 / 3, 'cup'), [item(1, 'cup')], 3).takes[0].left).toBe(0);
    expect(
      plan(need(0.3, 'kg'), [item(0.1, 'kg', { id: 'x' }), item(0.2, 'kg', { id: 'y' })])
    ).toEqual(
      expect.objectContaining({
        status: 'enough',
        takes: [expect.objectContaining({ left: 0 }), expect.objectContaining({ left: 0 })],
      })
    );
    expect(plan(need(1, 'tsp'), [item(1, 'l')]).takes[0].left).toBe(0.995);
  });

  it('can be cooked unless something is certainly missing', () => {
    const line = (stock: CookStock[], ingredient = need(2, 'pcs')) => plan(ingredient, stock);
    expect(canCook([])).toBe(true);
    expect(
      canCook([
        line([item(2, 'pcs')]),
        line([item(2, 'pcs', { mine: false })]),
        line([item(9, 'g')]),
        line([], need(0, 'g')),
      ])
    ).toBe(true);
    expect(canCook([line([item(2, 'pcs')]), line([item(1, 'pcs')])])).toBe(false);
    expect(canCook([line([])])).toBe(false);
  });
});

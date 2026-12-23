import { TestBed } from '@angular/core/testing';
import { insertRow, realDb } from '../../../testing/real-db';
import { InventoryItem } from '../models/inventory.model';
import { Ingredient } from '../models/ingredient.model';
import { ReceiptItem } from '../utils/receipt-parser';
import { DataEvent, DataEventsService } from './data-events.service';
import { DbService } from './db.service';
import { DuplicateReceiptError, ReceiptImportService } from './receipt-import.service';

const ME = 'user-1';
const AT = '2026-01-01T00:00:00.000Z';
const item = (name: string, quantity = 1): ReceiptItem => ({
  name,
  quantity,
  unit: 'pcs',
  source: 'original receipt line',
});

describe('ReceiptImportService (real SQLite schema)', () => {
  let db: DbService;
  let service: ReceiptImportService;
  let events: DataEvent[];
  const own = { userId: ME, createdAt: AT, updatedAt: AT };
  const stock = () => db.queryByUser<InventoryItem>('inventory');

  beforeEach(async () => {
    db = await realDb(ME);
    db.setHouseholdMembers(['user-2']);
    insertRow(db, 'ingredients', { id: 'milk', name: 'Milk', ...own });
    insertRow(db, 'ingredients', { id: 'shared', name: 'Eggs', ...own, userId: 'user-2' });
    insertRow(db, 'inventory', {
      id: 'old-milk',
      ingredientId: 'milk',
      quantity: 2,
      unit: 'l',
      minRestock: 1,
      expiry: '2027-01-01',
      location: 'fridge',
      ...own,
    });
    service = TestBed.inject(ReceiptImportService);
    events = [];
    TestBed.inject(DataEventsService)
      .on('inventory', 'ingredients')
      .subscribe(event => events.push(event));
  });

  it('creates new owned stock without changing old batches and reuses an exact owned ingredient', () => {
    expect(service.importItems([item(' milk ', 3), item('Rice'), item('RICE', 2)], ME)).toBe(3);
    const rows = stock();
    expect(rows.find(row => row.id === 'old-milk')).toMatchObject({
      quantity: 2,
      unit: 'l',
      expiry: '2027-01-01',
      location: 'fridge',
    });
    expect(rows.filter(row => row.ingredientId === 'milk' && row.id !== 'old-milk')).toMatchObject([
      { quantity: 3, unit: 'pcs', userId: ME, expiry: null, barcode: null },
    ]);
    const rice = db
      .queryByUser<Ingredient>('ingredients')
      .filter(ingredient => ingredient.name === 'Rice');
    expect(rice).toHaveLength(1);
    expect(rows.filter(row => row.ingredientId === rice[0].id)).toHaveLength(2);
    expect(events.map(event => event.table)).toEqual(['ingredients', 'inventory']);
    expect(db.getChangedRecords('inventory')).toHaveLength(4);
  });

  it('creates a personal ingredient rather than reusing a housemate-owned ingredient', () => {
    expect(service.ownIngredients().map(ingredient => ingredient.name)).toEqual(['Milk']);
    service.importItems([item('Eggs')], ME);
    const newStock = stock().find(row => row.id !== 'old-milk')!;
    expect(newStock.ingredientId).not.toBe('shared');
    expect(
      db
        .queryByUser<Ingredient>('ingredients')
        .find(ingredient => ingredient.id === newStock.ingredientId)
    ).toMatchObject({ name: 'Eggs', userId: ME });
  });

  it('rejects invalid quantities, empty selections and an account change before writing', () => {
    expect(() => service.importItems([item('Rice', 0)], ME)).toThrow();
    expect(() => service.importItems([], ME)).toThrow();
    expect(() => service.importItems([item('Rice')], 'different-user')).toThrow();
    expect(stock()).toHaveLength(1);
    expect(events).toEqual([]);
  });

  it('rolls back both ingredients and inventory if a later row fails', () => {
    const original = db.createInventoryItem.bind(db);
    vi.spyOn(db, 'createInventoryItem')
      .mockImplementationOnce(original)
      .mockImplementationOnce(() => {
        throw new Error('write failed');
      });
    expect(() => service.importItems([item('Rice'), item('Flour')], ME)).toThrow('write failed');
    expect(stock()).toHaveLength(1);
    expect(
      db
        .queryByUser<Ingredient>('ingredients')
        .map(ingredient => ingredient.name)
        .sort()
    ).toEqual(['Eggs', 'Milk']);
    expect(events).toEqual([]);
  });

  it('detects the same file or equivalent text, including after removing all imported lots', () => {
    const file = 'a'.repeat(64);
    const text = 'b'.repeat(64);
    service.importItems([item('Rice'), item('Flour')], ME, { file, text });
    expect(service.isDuplicate({ file })).toBe(true);
    expect(service.isDuplicate({ text })).toBe(true);
    expect(service.isDuplicate({ file: 'c'.repeat(64) })).toBe(false);
    const imported = stock().filter(row => row.id !== 'old-milk');
    imported.forEach(row => db.softDelete('inventory', row.id));
    expect(stock()).toHaveLength(1);
    expect(() => service.importItems([item('Rice')], ME, { text })).toThrow(DuplicateReceiptError);
    expect(stock()).toHaveLength(1);
  });

  it("does not mistake another household member's synced receipt for the user's own", () => {
    const file = 'a'.repeat(64);
    insertRow(db, 'inventory', {
      id: `inv-rcpt-${file}-none-user-2-0`,
      ingredientId: 'shared',
      quantity: 1,
      unit: 'pcs',
      minRestock: 0,
      ...own,
      userId: 'user-2',
    });
    expect(service.isDuplicate({ file })).toBe(false);
    expect(service.importItems([item('Eggs')], ME, { file })).toBe(1);
    expect(service.isDuplicate({ file })).toBe(true);
  });

  it('records a fingerprint only if the whole stock transaction commits', () => {
    const fingerprint = { text: 'b'.repeat(64) };
    const original = db.createInventoryItem.bind(db);
    vi.spyOn(db, 'createInventoryItem')
      .mockImplementationOnce(original)
      .mockImplementationOnce(() => {
        throw new Error('write failed');
      });
    expect(() => service.importItems([item('Rice'), item('Flour')], ME, fingerprint)).toThrow();
    expect(service.isDuplicate(fingerprint)).toBe(false);
    expect(service.importItems([item('Rice')], ME, fingerprint)).toBe(1);
  });
});

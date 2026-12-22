import { InventoryEditDialog } from './inventory-edit.dialog';

function bare(): InventoryEditDialog & Record<string, any> {
  return Object.create(InventoryEditDialog.prototype) as InventoryEditDialog & Record<string, any>;
}

function setup(existingBarcodeRows: any[] = []) {
  const component = bare();
  component.model = {
    id: '',
    ingredientId: 'milk',
    quantity: 2,
    unit: 'pcs',
    minRestock: 1,
    expiry: '',
  };
  component.db = {
    queryByUser: vi.fn(() => existingBarcodeRows),
    createInventoryItem: vi.fn(),
    updateInventoryItemDetails: vi.fn(),
  };
  component.snackbar = { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() };
  component.transloco = { translate: (key: string) => key };
  component.errorHandler = { handle: vi.fn(), handleWithMessage: vi.fn() };
  component.dataEvents = { emit: vi.fn() };
  component.ref = { close: vi.fn() };
  return component;
}

describe('InventoryEditDialog save conflicts', () => {
  it('blocks create when the barcode is already used by another row', () => {
    const component = setup([{ id: 'inv-other' }]);
    component.model.barcode = '12345';

    component.save();

    expect(component.db.queryByUser).toHaveBeenCalledWith(
      'inventory',
      'barcode = ? AND id != ?',
      ['12345', '']
    );
    expect(component.snackbar.error).toHaveBeenCalledWith('inventory.barcodeAlreadyInUse');
    expect(component.db.createInventoryItem).not.toHaveBeenCalled();
    expect(component.ref.close).not.toHaveBeenCalled();
  });

  it('allows create with a unique barcode and emits a create event', () => {
    const component = setup([]);
    component.model.barcode = '12345';

    component.save();

    expect(component.db.createInventoryItem).toHaveBeenCalledTimes(1);
    expect(component.db.createInventoryItem).toHaveBeenCalledWith(expect.objectContaining({ barcode: '12345' }));
    expect(component.dataEvents.emit).toHaveBeenCalledWith('inventory', 'create', component.model.id);
    expect(component.snackbar.success).toHaveBeenCalledWith('inventory.itemAdded');
    expect(component.ref.close).toHaveBeenCalledWith(true);
  });

  it('blocks edit when another row already owns the barcode', () => {
    const component = setup([{ id: 'inv-other' }]);
    component.model.id = 'inv-mine';
    component.model.barcode = '99999';

    component.save();

    expect(component.db.queryByUser).toHaveBeenCalledWith(
      'inventory',
      'barcode = ? AND id != ?',
      ['99999', 'inv-mine']
    );
    expect(component.snackbar.error).toHaveBeenCalledWith('inventory.barcodeAlreadyInUse');
    expect(component.db.updateInventoryItemDetails).not.toHaveBeenCalled();
  });

  it('allows edit to keep its own existing barcode', () => {
    const component = setup([]);
    component.model.id = 'inv-mine';
    component.model.barcode = '99999';

    component.save();

    expect(component.db.updateInventoryItemDetails).toHaveBeenCalledTimes(1);
    expect(component.db.updateInventoryItemDetails).toHaveBeenCalledWith('inv-mine', expect.objectContaining({ barcode: '99999' }));
    expect(component.dataEvents.emit).toHaveBeenCalledWith('inventory', 'update', 'inv-mine');
    expect(component.snackbar.success).toHaveBeenCalledWith('inventory.itemUpdated');
    expect(component.ref.close).toHaveBeenCalledWith(true);
  });

  it('skips the barcode lookup entirely when no barcode is set', () => {
    const component = setup([]);

    component.save();

    expect(component.db.queryByUser).not.toHaveBeenCalled();
    expect(component.db.createInventoryItem).toHaveBeenCalledTimes(1);
    expect(component.ref.close).toHaveBeenCalledWith(true);
  });

  it('reports a unique-constraint failure from exec as a barcode conflict', () => {
    const component = setup([]);
    component.db.createInventoryItem = vi.fn(() => {
      throw new Error('UNIQUE constraint failed: inventory.barcode');
    });

    component.save();

    expect(component.snackbar.error).toHaveBeenCalledWith('inventory.barcodeAlreadyInUse');
    expect(component.errorHandler.handle).not.toHaveBeenCalled();
    expect(component.ref.close).not.toHaveBeenCalled();
  });

  it('routes a non-conflict save failure through the error handler', () => {
    const component = setup([]);
    const error = new Error('disk full');
    component.db.createInventoryItem = vi.fn(() => {
      throw error;
    });

    component.save();

    expect(component.errorHandler.handle).toHaveBeenCalledWith(error, 'inventory.failedSaveItem');
    expect(component.snackbar.error).not.toHaveBeenCalledWith('inventory.barcodeAlreadyInUse');
    expect(component.ref.close).not.toHaveBeenCalled();
  });

  it('rejects save when the ingredient name is blank', () => {
    const component = setup([]);
    component.model.ingredientId = '   ';

    component.save();

    expect(component.snackbar.error).toHaveBeenCalledWith('inventory.enterIngredientName');
    expect(component.db.createInventoryItem).not.toHaveBeenCalled();
  });

  it('rejects save when quantity is not positive', () => {
    const component = setup([]);
    component.model.quantity = 0;

    component.save();

    expect(component.snackbar.error).toHaveBeenCalledWith('inventory.quantityMustBePositive');
    expect(component.db.createInventoryItem).not.toHaveBeenCalled();
  });

  it('rejects save when minRestock is negative', () => {
    const component = setup([]);
    component.model.minRestock = -1;

    component.save();

    expect(component.snackbar.error).toHaveBeenCalledWith('inventory.minRestockNegative');
    expect(component.db.createInventoryItem).not.toHaveBeenCalled();
  });
});

describe('InventoryEditDialog ingredient suggestions', () => {
  function withIngredients() {
    const component = setup([]);
    component.allIngredients = Array.from({ length: 10 }, (_, i) => ({ id: `ing-${i}`, name: `Item ${i}` }));
    component.filteredIngredients = [];
    component.ingredientSearch = '';
    return component;
  }

  it('offers nothing until the user types, so Escape on an untouched sheet closes it', () => {
    const component = withIngredients();
    component.filterIngredients('');
    expect(component.filteredIngredients).toEqual([]);
    component.filterIngredients('   ');
    expect(component.filteredIngredients).toEqual([]);
  });

  it('offers matches as soon as something is typed', () => {
    const component = withIngredients();
    component.filterIngredients('item 3');
    expect(component.filteredIngredients).toEqual([{ id: 'ing-3', name: 'Item 3' }]);
  });

  it('opens the first eight on Arrow Down before anything is typed', () => {
    const component = withIngredients();
    component.showIngredientSuggestions();
    expect(component.filteredIngredients.map((i: { id: string }) => i.id)).toEqual(
      ['ing-0', 'ing-1', 'ing-2', 'ing-3', 'ing-4', 'ing-5', 'ing-6', 'ing-7'],
    );
  });

  it('keeps the current matches on Arrow Down', () => {
    const component = withIngredients();
    component.filterIngredients('item 9');
    component.showIngredientSuggestions();
    expect(component.filteredIngredients).toEqual([{ id: 'ing-9', name: 'Item 9' }]);
  });
});

describe('InventoryEditDialog expiry', () => {
  it('stores the picked day as a local YYYY-MM-DD string', () => {
    const component = setup([]);
    // Late evening local time: toISOString() would give the next day east of UTC.
    component.expiryDate = new Date(2026, 11, 5, 23, 30);

    component.save();

    expect(component.db.createInventoryItem).toHaveBeenCalledWith(expect.objectContaining({ expiry: '2026-12-05' }));
  });

  it('stores no expiry when the field is empty', () => {
    const component = setup([]);
    component.expiryDate = null;

    component.save();

    expect(component.db.createInventoryItem).toHaveBeenCalledWith(expect.objectContaining({ expiry: null }));
  });

  it('refuses to save text the datepicker could not read, instead of dropping the date', () => {
    const component = setup([]);
    component.expiryModel = { hasError: (code: string) => code === 'matDatepickerParse' };

    component.save();

    expect(component.snackbar.error).toHaveBeenCalledWith('inventory.invalidExpiry');
    expect(component.db.createInventoryItem).not.toHaveBeenCalled();
    expect(component.ref.close).not.toHaveBeenCalled();
  });

  it('puts an OCR result into the datepicker as a local date', async () => {
    const component = setup([]);
    component.ocr = { extractExpiry: vi.fn(async () => '2026-12-05') };

    await component.onFile({ target: { files: [new File([''], 'label.jpg')] } });

    expect(component.model.expiry).toBe('2026-12-05');
    expect([component.expiryDate.getFullYear(), component.expiryDate.getMonth(), component.expiryDate.getDate()]).toEqual([2026, 11, 5]);
    expect(component.snackbar.success).toHaveBeenCalledWith('inventory.expiryExtracted');
  });

  it('shows the placeholder date in the adapter locale', () => {
    const component = setup([]);
    component.dateAdapter = { format: vi.fn(() => '31/12/2026') };
    component.dateFormats = { display: { dateInput: { day: 'numeric' } } };

    expect(component.expiryExample()).toBe('31/12/2026');
    const [date] = component.dateAdapter.format.mock.calls[0];
    expect([date.getMonth(), date.getDate()]).toEqual([11, 31]);
  });
});

describe('InventoryEditDialog labels', () => {
  function labelled(model: Record<string, unknown> = {}) {
    const component = setup();
    Object.assign(component.model, model);
    component.displayIngredient = (value: string) => value;
    component.ingredientSearch = 'Ragù ';
    component.expiryDate = new Date(2027, 0, 2);
    component.plural = { quantity: (n: number, unit: string) => `${n} ${unit}` };
    component.dateAdapter = { format: () => '1/2/2027' };
    component.dateFormats = { display: { dateInput: '' } };
    component.dialog = { open: vi.fn() };
    component.products = { byBarcode: vi.fn() };
    return component;
  }
  const opened = (component: Record<string, any>) => component.dialog.open.mock.calls[0][1].data;

  it('gives an item without a barcode a code of its own', () => {
    const component = labelled();
    component.openLabel();

    expect(component.model.barcode).toMatch(/^PP-/);
    expect(opened(component)).toEqual({
      label: { name: 'Ragù', code: component.model.barcode, details: ['2 pcs', 'label.useBy'] },
      unsaved: true,
    });
    // Opening it again shows the same label.
    const code = component.model.barcode;
    component.openLabel();
    expect(component.model.barcode).toBe(code);
  });

  it('uses the barcode an item has, and leaves out what is not filled in', () => {
    const component = labelled({ id: 'inv-1', barcode: '8001234567890', quantity: null });
    component.data = { id: 'inv-1', barcode: '8001234567890' };
    component.expiryDate = null;
    component.openLabel();
    expect(opened(component)).toEqual({ label: { name: 'Ragù', code: '8001234567890', details: [] }, unsaved: false });
  });

  it('never looks a label up in the product database', () => {
    const component = labelled({ barcode: 'PP-7K3M9Q2X' });
    component.lookUpBarcode();
    expect(component.products.byBarcode).not.toHaveBeenCalled();
    expect(component.snackbar.info).toHaveBeenCalledWith('label.unused');
    expect(component.isProductBarcode).toBe(false);
  });

  it('says at once when a scanned code belongs to another item', () => {
    for (const barcode of ['PP-7K3M9Q2X', '8001234567890']) {
      const component = labelled({ barcode });
      component.db.queryByUser.mockReturnValue([{ id: 'other' }]);
      component.lookUpBarcode();
      expect(component.snackbar.error).toHaveBeenCalledWith('inventory.barcodeAlreadyInUse');
      expect(component.products.byBarcode).not.toHaveBeenCalled();
    }
  });
});

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { of } from 'rxjs';
import { IngredientEditDialog } from './ingredient-edit.dialog';
import { DbService } from '../../../core/services/db.service';
import { DataEventsService } from '../../../core/services/data-events.service';
import { NutritionService } from '../../../core/services/nutrition.service';
import { translocoTesting } from '../../../../testing/transloco-testing';

describe('IngredientEditDialog', () => {
  let fixture: ComponentFixture<IngredientEditDialog>;
  let component: IngredientEditDialog;
  let dbSpy: {
    createIngredient: ReturnType<typeof vi.fn>;
    updateIngredientDetails: ReturnType<typeof vi.fn>;
    getIngredientCategories: ReturnType<typeof vi.fn>;
  };
  let dialogRefSpy: { close: ReturnType<typeof vi.fn> };
  let matDialogSpy: { open: ReturnType<typeof vi.fn> };
  let dataEventsSpy: { emit: ReturnType<typeof vi.fn> };
  let nutritionSpy: { updateIngredientNutrition: ReturnType<typeof vi.fn> };

  async function setup(data: any = null) {
    dbSpy = {
      createIngredient: vi.fn(),
      updateIngredientDetails: vi.fn(),
      getIngredientCategories: vi.fn().mockReturnValue([{ id: 'c1', name: 'Dairy' }]),
    };
    dialogRefSpy = { close: vi.fn() };
    matDialogSpy = { open: vi.fn() };
    dataEventsSpy = { emit: vi.fn() };
    nutritionSpy = { updateIngredientNutrition: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [
        IngredientEditDialog,
        MatIconTestingModule,
        translocoTesting(),
      ],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: dialogRefSpy },
        { provide: MatDialog, useValue: matDialogSpy },
        { provide: DbService, useValue: dbSpy },
        { provide: DataEventsService, useValue: dataEventsSpy },
        { provide: NutritionService, useValue: nutritionSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(IngredientEditDialog);
    component = fixture.componentInstance;
    // MatDialogModule (imported by the component) re-provides the real MatDialog,
    // which shadows the TestBed-level override, so replace it directly on the instance.
    (component as any).dialog = matDialogSpy;
  }

  it('starts with a blank model when creating a new ingredient', async () => {
    await setup(null);
    expect(component.model.id).toBe('');
    expect(component.model.notifyStartDays).toBe(3);
  });

  it('clones the provided ingredient when editing', async () => {
    const existing = { id: 'ing-1', name: 'Milk', categoryId: 'c1' };
    await setup(existing);
    expect(component.model).toEqual(existing);
    expect(component.model).not.toBe(existing);
  });

  it('loads ingredient categories on init', async () => {
    await setup(null);
    component.ngOnInit();
    expect(component.categories).toEqual([{ id: 'c1', name: 'Dairy' }]);
  });

  it('falls back to an empty category list when the lookup throws', async () => {
    await setup(null);
    dbSpy.getIngredientCategories.mockImplementation(() => { throw new Error('db not ready'); });
    component.ngOnInit();
    expect(component.categories).toEqual([]);
  });

  describe('hasNutrition', () => {
    it('is false without a positive energy value', async () => {
      await setup(null);
      expect(component.hasNutrition()).toBe(false);
      component.model.energyKcal = 0;
      expect(component.hasNutrition()).toBe(false);
    });

    it('is true once energy is set', async () => {
      await setup(null);
      component.model.energyKcal = 120;
      expect(component.hasNutrition()).toBe(true);
    });
  });

  describe('openNutritionEdit', () => {
    it('assigns a temporary id for a brand-new ingredient before opening the dialog', async () => {
      await setup(null);
      matDialogSpy.open.mockReturnValue({ afterClosed: () => of(null) });

      component.openNutritionEdit();

      expect(component.model.id).toMatch(/^ing-/);
      expect(matDialogSpy.open).toHaveBeenCalled();
    });

    it('stores the returned nutrition data onto the model for saving later', async () => {
      const nutrition = { energyKcal: 100, proteinG: 5, carbsG: 10, fatG: 2, fiberG: 1, sugarG: 1, sodiumMg: 50 };
      await setup({ id: 'ing-1', name: 'Milk' });
      matDialogSpy.open.mockReturnValue({ afterClosed: () => of(nutrition) });

      component.openNutritionEdit();

      expect(component.model.energyKcal).toBe(100);
      expect(component.model.proteinG).toBe(5);
    });

    it('leaves the model untouched when the nutrition dialog is cancelled', async () => {
      await setup({ id: 'ing-1', name: 'Milk', energyKcal: 50 });
      matDialogSpy.open.mockReturnValue({ afterClosed: () => of(null) });

      component.openNutritionEdit();

      expect(component.model.energyKcal).toBe(50);
    });
  });

  describe('canSave', () => {
    it('is false for a blank or whitespace-only name', async () => {
      await setup(null);
      component.model.name = '';
      expect(component.canSave()).toBe(false);
      component.model.name = '   ';
      expect(component.canSave()).toBe(false);
    });

    it('is true once a name is entered', async () => {
      await setup(null);
      component.model.name = 'Flour';
      expect(component.canSave()).toBe(true);
    });

    it('disables the save button while the name is blank', async () => {
      await setup(null);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const buttons: HTMLButtonElement[] = Array.from(fixture.nativeElement.querySelectorAll('[mat-dialog-actions] button'));
      expect(buttons[buttons.length - 1].disabled).toBe(true);
    });
  });

  describe('save', () => {
    it('does nothing when the name is blank', async () => {
      await setup(null);
      component.model.name = '  ';

      component.save();

      expect(dbSpy.createIngredient).not.toHaveBeenCalled();
      expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });

    it('inserts a new ingredient and closes with true', async () => {
      await setup(null);
      component.model = { id: '', name: 'Flour', categoryId: 'c1', defaultShelfLifeDays: 30, notifyStartDays: 3, notifyRepeatDays: 1 };

      component.save();

      expect(dbSpy.createIngredient).toHaveBeenCalledWith(expect.objectContaining({ name: 'Flour', categoryId: 'c1' }));
      expect(dataEventsSpy.emit).toHaveBeenCalledWith('ingredients', 'create', expect.stringMatching(/^ing-/));
      expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
    });

    it('updates an existing ingredient', async () => {
      await setup({ id: 'ing-1', name: 'Milk', categoryId: 'c1' });

      component.save();

      expect(dbSpy.updateIngredientDetails).toHaveBeenCalledWith('ing-1', expect.objectContaining({ name: 'Milk', categoryId: 'c1' }));
      expect(dataEventsSpy.emit).toHaveBeenCalledWith('ingredients', 'update', 'ing-1');
      expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
    });

    it('persists pending nutrition captured from the sub-dialog', async () => {
      const nutrition = { energyKcal: 100, proteinG: 5, carbsG: 10, fatG: 2, fiberG: 1, sugarG: 1, sodiumMg: 50 };
      await setup({ id: 'ing-1', name: 'Milk' });
      matDialogSpy.open.mockReturnValue({ afterClosed: () => of(nutrition) });
      component.openNutritionEdit();

      component.save();

      expect(nutritionSpy.updateIngredientNutrition).toHaveBeenCalledWith('ing-1', nutrition);
    });

    it('creates a new ingredient that was given nutrition first', async () => {
      const nutrition = { energyKcal: 100, proteinG: 5, carbsG: 10, fatG: 2 };
      await setup({ name: 'Oats' }); // what a scanned product passes in: a name, no row yet
      matDialogSpy.open.mockReturnValue({ afterClosed: () => of(nutrition) });
      component.openNutritionEdit();

      component.save();

      const { id } = dbSpy.createIngredient.mock.calls[0][0];
      expect(dbSpy.updateIngredientDetails).not.toHaveBeenCalled();
      expect(nutritionSpy.updateIngredientNutrition).toHaveBeenCalledWith(id, nutrition);
      expect(dataEventsSpy.emit).toHaveBeenCalledWith('ingredients', 'create', id);
    });

    it('does not touch nutrition when none was captured', async () => {
      await setup({ id: 'ing-1', name: 'Milk' });

      component.save();

      expect(nutritionSpy.updateIngredientNutrition).not.toHaveBeenCalled();
    });
  });

  describe('close', () => {
    it('closes the dialog with false', async () => {
      await setup(null);
      component.close();
      expect(dialogRefSpy.close).toHaveBeenCalledWith(false);
    });
  });
});

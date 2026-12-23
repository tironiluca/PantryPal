import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { CookingService } from '../../../core/services/cooking.service';
import { DbService } from '../../../core/services/db.service';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { NutritionService } from '../../../core/services/nutrition.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { CookLine } from '../../../core/utils/cook-plan';
import { translocoTesting } from '../../../../testing/transloco-testing';
import { CookDialog, CookDialogData } from './cook.dialog';

const line = (overrides: Partial<CookLine>): CookLine => ({
  ingredientId: overrides.name ?? 'i',
  name: 'Rice',
  needed: 200,
  unit: 'g',
  have: 1000,
  takes: [],
  incomparable: [],
  status: 'enough',
  ...overrides,
});
const taking = { takes: [{ id: 'a', take: 0.2, left: 0.8, unit: 'kg' }] };

describe('CookDialog', () => {
  const cooking = { plan: vi.fn(), cook: vi.fn(), finish: vi.fn() };
  const nutrition = { servingNutrition: vi.fn(), getGoals: vi.fn() };
  const snackbar = { success: vi.fn(), warning: vi.fn() };
  const errorHandler = { handle: vi.fn() };
  const ref = { close: vi.fn() };
  let recipe: Record<string, unknown>;

  beforeEach(() => {
    vi.resetAllMocks();
    recipe = { id: 'r', name: 'Rice pudding', servings: 4, steps: '["Simmer.","Serve."]' };
    cooking.plan.mockReturnValue([line(taking)]);
    cooking.cook.mockReturnValue([]);
    nutrition.servingNutrition.mockReturnValue({ perServing: { energyKcal: 540, proteinG: 12.5, carbsG: 80, fatG: 9 }, uncounted: [] });
    nutrition.getGoals.mockReturnValue(null);
  });

  function render(data: Partial<CookDialogData> = {}) {
    TestBed.configureTestingModule({
      imports: [CookDialog, MatIconTestingModule, translocoTesting()],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { recipeId: 'r', ...data } },
        { provide: MatDialogRef, useValue: ref },
        { provide: CookingService, useValue: cooking },
        { provide: DbService, useValue: { getRecipe: () => recipe } },
        { provide: NutritionService, useValue: nutrition },
        { provide: SnackbarService, useValue: snackbar },
        { provide: ErrorHandlerService, useValue: errorHandler },
      ],
    });
    const fixture = TestBed.createComponent(CookDialog);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = (selector = '*') =>
      (el.querySelector(selector)?.textContent ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
    const press = (name: string) => {
      [...el.querySelectorAll('button')]
        .find(b => b.getAttribute('aria-label') === name || b.textContent?.includes(name))!
        .click();
      fixture.detectChanges();
    };
    const tick = () => el.querySelector<HTMLInputElement>('.log input[type="checkbox"]')!;
    const log = () => {
      tick().click();
      fixture.detectChanges();
    };
    return { el, text, press, tick, log };
  }

  it('scales by servings, one at a time', () => {
    const { text, press } = render();
    expect(text('.amount')).toContain('4 servings');
    press('More');
    press('More');
    expect(text('.amount')).toContain('6 servings');
    expect(cooking.plan).toHaveBeenLastCalledWith('r', 1.5);
    press('Take from inventory');
    expect(cooking.cook).toHaveBeenCalledWith('r', 1.5, undefined, undefined);
    expect(ref.close).toHaveBeenCalledWith(true);
  });

  it('stays between one serving and twenty times the recipe', () => {
    recipe['servings'] = 1;
    const { el, press } = render();
    const [less, more] = [...el.querySelectorAll<HTMLButtonElement>('.amount button')];
    expect(less.disabled).toBe(true);
    for (let i = 0; i < 25; i++) press('More');
    expect(more.disabled).toBe(true);
    expect(cooking.plan).toHaveBeenLastCalledWith('r', 20);
  });

  it('counts how often to cook a recipe that does not say what it makes', () => {
    recipe['servings'] = null;
    const { text, press } = render();
    expect(text('.amount')).toContain('×1');
    press('More');
    expect(text('.amount')).toContain('×2');
    expect(cooking.plan).toHaveBeenLastCalledWith('r', 2);
  });

  it('says for each ingredient what is there and what stays', () => {
    cooking.plan.mockReturnValue([
      line({ name: 'Rice' }),
      line({ name: 'Milk', needed: 2, have: 1, unit: 'l', status: 'short' }),
      line({ name: 'Eggs', have: 0, status: 'none' }),
      line({
        name: 'Tomatoes',
        needed: 3,
        unit: 'pcs',
        have: 0,
        status: 'units',
        incomparable: [{ quantity: 500, unit: 'g' }],
      }),
      line({ name: 'Butter', status: 'shared' }),
      line({ name: 'Salt', needed: 0, status: 'free' }),
    ]);
    const { el } = render();
    const rows = [...el.querySelectorAll('ul li')].map(li =>
      ['.need', '.stock'].map(s => li.querySelector(s)!.textContent!.replace(/\s+/g, ' ').trim())
    );
    expect(rows).toEqual([
      ['200 g Rice', 'You have 1000 g, 800 g will be left'],
      ['2 l Milk', 'You have 1 l, 1 l missing'],
      ['200 g Eggs', 'Not in your inventory'],
      ['3 pcs Tomatoes', "You have 500 g, which can't be converted: update it yourself"],
      ['200 g Butter', "Enough together with a housemate's, which only they can update"],
      ['Salt', 'To taste'],
    ]);
    expect([...el.querySelectorAll('ol li')].map(li => li.textContent)).toEqual([
      'Simmer.',
      'Serve.',
    ]);
    // None of these lines takes anything, so there is nothing to confirm.
    expect(el.textContent).not.toContain('Take from inventory');
  });

  it('names what it could not take', () => {
    cooking.cook.mockReturnValue([line({ name: 'Milk' }), line({ name: 'Eggs' })]);
    render().press('Take from inventory');
    expect(snackbar.warning).toHaveBeenCalledWith(
      'Inventory updated. Check these yourself: Milk, Eggs'
    );
  });

  it('completes a planned meal, with or without the inventory', () => {
    const meal = { id: 'm', servings: 3, date: '2026-01-05', mealType: 'dinner' as const };
    const { text, press } = render({ meal });
    expect(text('.amount')).toContain('3 servings');
    press('Take from inventory');
    expect(cooking.cook).toHaveBeenCalledWith('r', 0.75, 'm', undefined);

    press('Only mark complete');
    expect(cooking.finish).toHaveBeenCalledWith('m', undefined);
    expect(snackbar.success).toHaveBeenLastCalledWith('Marked as complete');
  });

  it('counts a recipe that does not say what it makes as one serving', () => {
    recipe['servings'] = 0;
    const { text } = render({ meal: { id: 'm', servings: 3, date: '2026-01-05', mealType: 'dinner' } });
    expect(text('.amount')).toContain('×3');
    expect(cooking.plan).toHaveBeenLastCalledWith('r', 3);
  });

  it('stays open when the change failed', () => {
    cooking.cook.mockImplementation(() => {
      throw new Error('locked');
    });
    render().press('Take from inventory');
    expect(errorHandler.handle).toHaveBeenCalledWith(
      expect.any(Error),
      "Couldn't update the inventory"
    );
    expect(ref.close).not.toHaveBeenCalled();
  });

  describe('logging what was eaten', () => {
    const dinner = { id: 'm', servings: 4, date: '2026-01-05', mealType: 'dinner' as const };

    it('is off for someone without goals, and on for someone with them', () => {
      expect(render().tick().checked).toBe(false);
      TestBed.resetTestingModule();
      nutrition.getGoals.mockReturnValue({ dailyKcalGoal: 2000 });
      expect(render().tick().checked).toBe(true);
    });

    it('logs one serving of a meal for four, on the day it was planned', () => {
      const { text, press, log } = render({ meal: dinner });
      log();
      press('Take from inventory');
      expect(text('.log')).toContain('Logged as Dinner on Mon, Jan 5');
      expect(cooking.cook).toHaveBeenCalledWith('r', 1, 'm', {
        date: '2026-01-05', mealType: 'dinner', recipeId: 'r', servings: 1, mealPlanId: 'm',
      });
      expect(snackbar.success).toHaveBeenCalledWith('Inventory updated. Meal logged');
    });

    it('counts in half servings, and never more than was cooked', () => {
      nutrition.getGoals.mockReturnValue({});
      recipe['servings'] = 2;
      const { text, press } = render();
      expect(text('.log')).toContain('540 kcal');
      press('I ate more');
      expect(text('.portion')).toContain('1.5 servings');
      expect(text('.log')).toContain('810 kcal');
      for (let i = 0; i < 5; i++) press('I ate more');
      expect(text('.portion')).toContain('2 servings');
      press('Less');
      expect(text('.portion')).toContain('1 serving');
      press('I ate less');
      press('I ate less');
      expect(text('.portion')).toContain('0.5 servings');
      expect(text('.log')).toContain('270 kcal');
    });

    it('asks which meal it was when it was not planned, and can log without cooking', () => {
      vi.useFakeTimers({ now: new Date(2026, 0, 5, 23, 30), toFake: ['Date'] });
      try {
        const { el, press, log } = render();
        expect(el.textContent).not.toContain('Only log the meal');
        log();
        press('Lunch');
        press('Only log the meal');
        expect(cooking.finish).toHaveBeenCalledWith(undefined, {
          date: '2026-01-05', mealType: 'lunch', recipeId: 'r', servings: 1, mealPlanId: undefined,
        });
        expect(snackbar.success).toHaveBeenCalledWith('Meal logged');
        expect(ref.close).toHaveBeenCalledWith(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('marks a planned meal complete and logs it, without the inventory', () => {
      nutrition.getGoals.mockReturnValue({});
      const { el, press } = render({ meal: dinner });
      expect(el.textContent).not.toContain('Only mark complete');
      press('Mark Complete');
      expect(cooking.finish).toHaveBeenCalledWith('m', expect.objectContaining({ servings: 1, mealPlanId: 'm' }));
      expect(snackbar.success).toHaveBeenCalledWith('Marked as complete. Meal logged');
    });

    it('says which ingredients are not counted', () => {
      nutrition.getGoals.mockReturnValue({});
      nutrition.servingNutrition.mockReturnValue({ perServing: { energyKcal: 1, proteinG: 0, carbsG: 0, fatG: 0 }, uncounted: ['Eggs', 'Honey'] });
      expect(render().text('.log')).toContain('Not counted: Eggs, Honey');
    });

    it('cannot log a recipe it knows nothing about, and says why', () => {
      nutrition.getGoals.mockReturnValue({});
      nutrition.servingNutrition.mockReturnValue({ perServing: null, uncounted: ['Eggs'] });
      const { text, press, tick } = render();
      expect([tick().checked, tick().disabled]).toEqual([false, true]);
      expect(text('.log')).toContain('nutrition data');
      press('Take from inventory');
      expect(cooking.cook).toHaveBeenCalledWith('r', 1, undefined, undefined);
    });

    it('says that one serving is the whole recipe when it does not say what it makes', () => {
      nutrition.getGoals.mockReturnValue({});
      recipe['servings'] = null;
      expect(render().text('.log')).toContain('this counts all of it');
    });

    it('stays open when it could not be logged', () => {
      nutrition.getGoals.mockReturnValue({});
      cooking.finish.mockImplementation(() => { throw new Error('full'); });
      render().press('Only log the meal');
      expect(errorHandler.handle).toHaveBeenCalledWith(expect.any(Error), "Couldn't log the meal");
      expect(ref.close).not.toHaveBeenCalled();
    });
  });
});

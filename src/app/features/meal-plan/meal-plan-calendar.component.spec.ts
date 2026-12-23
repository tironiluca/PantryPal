import { TestBed } from '@angular/core/testing';
import { BreakpointObserver } from '@angular/cdk/layout';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoService } from '@jsverse/transloco';
import { of } from 'rxjs';
import { MealPlanCalendarComponent } from './meal-plan-calendar.component';
import { CookDialog } from '../../shared/dialogs/cook/cook.dialog';
import { MealPlanService, MealPlanWithRecipe } from '../../core/services/meal-plan.service';
import { AuthService } from '../../core/services/auth.service';
import { NutritionService } from '../../core/services/nutrition.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { DataEventsService } from '../../core/services/data-events.service';
import { DbService } from '../../core/services/db.service';
import { LocaleDateAdapter } from '../../core/services/locale-date-adapter';
import { translocoTesting } from '../../../testing/transloco-testing';

interface Options {
  /** Phone-width screen, where the page opens on the week view. */
  phone?: boolean;
  lang?: string;
  date?: Date;
}

/**
 * Builds the component in an injection context with mocked services and the
 * real LocaleDateAdapter, so the computed names, week start and ranges run for real.
 */
function create(options: Options = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [
      translocoTesting({
        translocoConfig: { availableLangs: ['en', 'it'], defaultLang: options.lang ?? 'en', reRenderOnLangChange: true },
      }),
    ],
    providers: [
      LocaleDateAdapter,
      { provide: BreakpointObserver, useValue: { isMatched: () => !!options.phone } },
      {
        provide: MealPlanService,
        useValue: { getPlanForDateRange: vi.fn(() => []), markAsCompleted: vi.fn(), removeMeal: vi.fn() },
      },
      { provide: NutritionService, useValue: { unlogMeal: vi.fn(() => false) } },
      { provide: AuthService, useValue: {} },
      { provide: MatDialog, useValue: { open: vi.fn() } },
      { provide: SnackbarService, useValue: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() } },
      { provide: DataEventsService, useValue: { emit: vi.fn(), on: vi.fn(() => of(null)) } },
      {
        provide: DbService,
        useValue: {
          getRecipeIngredients: vi.fn(() => []),
          canModify: vi.fn((row: any) => !row?.userId || row.userId === 'u1'),
        },
      },
    ],
  });
  const component = TestBed.runInInjectionContext(
    () => new MealPlanCalendarComponent()
  ) as MealPlanCalendarComponent & Record<string, any>;
  component.currentDate.set(options.date ?? new Date(2026, 5, 15)); // a Monday
  return { component, transloco: TestBed.inject(TranslocoService) };
}

function bare(): MealPlanCalendarComponent & Record<string, any> {
  return create().component;
}

function meal(overrides: Partial<MealPlanWithRecipe> = {}): MealPlanWithRecipe {
  return {
    id: 'm1',
    userId: 'u1',
    date: '2026-06-15',
    mealType: 'dinner',
    recipeId: 'r1',
    recipeName: 'Soup',
    servings: 2,
    completed: false,
    version: 1,
    isDeleted: false,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  } as MealPlanWithRecipe;
}

describe('MealPlanCalendarComponent', () => {
  describe('view mode', () => {
    it('opens on the week view on a phone', () => {
      expect(create({ phone: true }).component.viewMode()).toBe('week');
    });

    it('opens on the month grid on wider screens', () => {
      expect(create().component.viewMode()).toBe('calendar');
    });

    it('switching to the week view shows this week when the month holds today', () => {
      vi.setSystemTime(new Date(2026, 5, 24));
      const { component } = create({ date: new Date(2026, 5, 1) });

      component.setViewMode('week');

      expect(component.currentDate()).toEqual(new Date(2026, 5, 24));
      expect(component.viewMode()).toBe('week');
      vi.useRealTimers();
    });

    it('switching to the week view keeps another month where it is', () => {
      vi.setSystemTime(new Date(2026, 5, 24));
      const { component } = create({ date: new Date(2026, 8, 1) });

      component.setViewMode('week');

      expect(component.currentDate()).toEqual(new Date(2026, 8, 1));
      vi.useRealTimers();
    });
  });

  describe('locale', () => {
    it('starts English (US) weeks on Sunday with English names', () => {
      const { component } = create();

      expect(component.firstDayOfWeek()).toBe(0);
      expect(component.weekDays()[0]).toBe('Sun');
      expect(component.title()).toBe('June 2026');
    });

    it('starts Italian weeks on Monday with Italian names', () => {
      const { component } = create({ lang: 'it' });

      expect(component.firstDayOfWeek()).toBe(1);
      expect(component.weekDays()).toEqual(['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom']);
      expect(component.title()).toBe('giugno 2026');
    });

    it('follows a language change without reloading', () => {
      const { component, transloco } = create();
      expect(component.weekDays()[0]).toBe('Sun');

      transloco.setActiveLang('it');

      expect(component.weekDays()[0]).toBe('lun');
      expect(component.calendarDays()[0].weekday).toBe('lun');
    });

    it('titles the week view with its date range', () => {
      const { component } = create({ lang: 'it' });
      component.viewMode.set('week');

      expect(component.title()).toMatch(/15\s*[–-]\s*21 giu 2026/);
    });
  });

  describe('days', () => {
    it('builds a 6-week grid from the week holding the 1st', () => {
      const { component } = create({ lang: 'it' });
      const days = component.calendarDays();

      expect(days).toHaveLength(42);
      expect(days[0].date).toEqual(new Date(2026, 5, 1));
      expect(days[41].date).toEqual(new Date(2026, 6, 12));
      expect(days[0].isCurrentMonth).toBe(true);
      expect(days[41].isCurrentMonth).toBe(false);
    });

    it('lists every day of the week, empty days included, with their meals', () => {
      const { component } = create();
      component.mealPlans.set([meal({ date: '2026-06-16', mealType: 'lunch' })]);

      const days = component.weekViewDays();

      expect(days.map((d: any) => d.dateString)).toEqual([
        '2026-06-14', '2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19', '2026-06-20',
      ]);
      expect(days[2].meals.lunch).toHaveLength(1);
      expect(days[0].meals.lunch).toHaveLength(0);
    });

    it('names each day in full for screen readers, in the app language (U8)', () => {
      const { component, transloco } = create();
      const monday = () => component.calendarDays().find((d: any) => d.dateString === '2026-06-15');

      expect(monday().label).toBe('Monday, June 15');
      expect(transloco.translate('mealPlan.addSlotOn', { type: 'Lunch', date: monday().label }))
        .toBe('Add Lunch on Monday, June 15');

      transloco.setActiveLang('it');
      expect(monday().label).toBe('lunedì 15 giugno');
    });
  });

  describe('month grid by keyboard', () => {
    /** Presses `key` on `date`'s button and returns the day that takes the Tab stop. */
    function press(component: ReturnType<typeof bare>, key: string, date: Date, init: KeyboardEventInit = {}) {
      const event = new KeyboardEvent('keydown', { key, cancelable: true, ...init });
      Object.defineProperty(event, 'currentTarget', { value: document.createElement('button') });
      component.moveByKey(event, { date });
      return { active: component.activeDay(), handled: event.defaultPrevented };
    }

    it.each([
      ['ArrowLeft', '2026-06-16'],
      ['ArrowRight', '2026-06-18'],
      ['ArrowUp', '2026-06-10'],
      ['ArrowDown', '2026-06-24'],
      ['Home', '2026-06-14'],
      ['End', '2026-06-20'],
      ['PageUp', '2026-05-17'],
      ['PageDown', '2026-07-17'],
    ])('%s from Wednesday 17 June goes to %s', (key, expected) => {
      const component = bare();
      expect(press(component, key, new Date(2026, 5, 17))).toEqual({ active: expected, handled: true });
      expect(component.tabStopDay()).toBe(expected);
    });

    it('Home and End follow the language\'s week', () => {
      const { component } = create({ lang: 'it' });
      expect(press(component, 'Home', new Date(2026, 5, 17)).active).toBe('2026-06-15');
      expect(press(component, 'End', new Date(2026, 5, 17)).active).toBe('2026-06-21');
    });

    it('shows and loads the month a day belongs to', () => {
      const component = bare();
      press(component, 'ArrowLeft', new Date(2026, 5, 1));
      expect(component.currentMonthYear()).toBe('May 2026');
      expect(component.mealPlanService.getPlanForDateRange).toHaveBeenCalledTimes(1);
    });

    it('leaves other keys and browser shortcuts alone', () => {
      const component = bare();
      expect(press(component, 'Enter', new Date(2026, 5, 17))).toEqual({ active: null, handled: false });
      expect(press(component, 'ArrowLeft', new Date(2026, 5, 17), { altKey: true })).toEqual({ active: null, handled: false });
    });

    it('starts on today, or on the 1st in another month', () => {
      vi.useFakeTimers({ now: new Date(2026, 5, 15, 12) });
      try {
        const component = bare();
        expect(component.tabStopDay()).toBe('2026-06-15');
        component.next();
        expect(component.tabStopDay()).toBe('2026-07-01');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('loadMealPlans / navigation', () => {
    it('loads every day of the month grid, leading and trailing days included', () => {
      const { component } = create();
      const plans = [meal()];
      component.mealPlanService.getPlanForDateRange.mockReturnValue(plans);

      component.loadMealPlans();

      expect(component.mealPlanService.getPlanForDateRange).toHaveBeenCalledWith('2026-05-31', '2026-07-11');
      expect(component.mealPlans()).toBe(plans);
    });

    it('reloads when a language change moves the week start', () => {
      const { component, transloco } = create({ phone: true });
      component.ngOnInit();
      expect(component.mealPlanService.getPlanForDateRange).toHaveBeenLastCalledWith('2026-06-14', '2026-06-20');

      transloco.setActiveLang('it');

      expect(component.mealPlanService.getPlanForDateRange).toHaveBeenLastCalledWith('2026-06-15', '2026-06-21');
      expect(component.weekViewDays()[0].dateString).toBe('2026-06-15');
    });

    it('loads only the shown week in the week view', () => {
      const { component } = create({ lang: 'it' });
      component.viewMode.set('week');

      component.loadMealPlans();

      expect(component.mealPlanService.getPlanForDateRange).toHaveBeenCalledWith('2026-06-15', '2026-06-21');
    });

    it('previous steps back a month to the 1st and reloads', () => {
      const component = bare();
      component.loadMealPlans = vi.fn();

      component.previous();

      expect(component.currentDate()).toEqual(new Date(2026, 4, 1));
      expect(component.loadMealPlans).toHaveBeenCalled();
    });

    it('next steps forward a month to the 1st', () => {
      const component = bare();
      component.loadMealPlans = vi.fn();

      component.next();

      expect(component.currentDate()).toEqual(new Date(2026, 6, 1));
    });

    it('previous and next step a week at a time in the week view', () => {
      const component = bare();
      component.viewMode.set('week');
      component.loadMealPlans = vi.fn();

      component.next();
      expect(component.currentDate()).toEqual(new Date(2026, 5, 22));

      component.previous();
      component.previous();
      expect(component.currentDate()).toEqual(new Date(2026, 5, 8));
      expect(component.loadMealPlans).toHaveBeenCalledTimes(3);
    });

    it('goToToday resets to the current date', () => {
      vi.setSystemTime(new Date(2026, 7, 1));
      const component = bare();
      component.loadMealPlans = vi.fn();

      component.goToToday();

      expect(component.currentDate()).toEqual(new Date(2026, 7, 1));
      vi.useRealTimers();
    });
  });

  describe('dialog-driven actions', () => {
    it('shows success when a meal is added via the quick-add dialog', () => {
      const component = bare();
      component.dialog.open.mockReturnValue({ afterClosed: () => of(true) });

      component.openAddDialog();

      expect(component.snackbar.success).toHaveBeenCalledWith('Meal added to plan!');
    });

    it('does nothing when the add dialog is cancelled', () => {
      const component = bare();
      component.dialog.open.mockReturnValue({ afterClosed: () => of(false) });

      component.addMealToSlot('2026-06-15', 'lunch');

      expect(component.snackbar.success).not.toHaveBeenCalled();
    });

    it('shows success when a meal is updated', () => {
      const component = bare();
      component.dialog.open.mockReturnValue({ afterClosed: () => of(true) });

      component.editMeal(meal());

      expect(component.snackbar.success).toHaveBeenCalledWith('Meal updated!');
    });

    it('deletes the meal when confirmed', () => {
      const component = bare();
      component.loadMealPlans = vi.fn();
      component.dialog.open.mockReturnValue({ afterClosed: () => of(true) });

      component.deleteMeal(meal());

      expect(component.mealPlanService.removeMeal).toHaveBeenCalledWith('m1');
      expect(component.dataEvents.emit).toHaveBeenCalledWith('meal_plans', 'delete', 'm1');
      expect(component.snackbar.success).toHaveBeenCalledWith('Meal removed from plan');
    });

    it('does not delete the meal when cancelled', () => {
      const component = bare();
      component.dialog.open.mockReturnValue({ afterClosed: () => of(false) });

      component.deleteMeal(meal());

      expect(component.mealPlanService.removeMeal).not.toHaveBeenCalled();
    });
  });

  describe('toggleCompleted', () => {
    it('marks a completed meal as incomplete without prompting', () => {
      const component = bare();
      component.loadMealPlans = vi.fn();

      component.toggleCompleted(meal({ completed: true }));

      expect(component.mealPlanService.markAsCompleted).toHaveBeenCalledWith('m1', false);
      expect(component.dialog.open).not.toHaveBeenCalled();
      expect(component.snackbar.success).toHaveBeenCalledWith('Marked as incomplete');
    });

    it('takes it out of the nutrition log too, and says so', () => {
      const component = bare();
      component.loadMealPlans = vi.fn();
      vi.mocked(TestBed.inject(NutritionService).unlogMeal).mockReturnValue(true);
      component.toggleCompleted(meal({ completed: true }));
      expect(TestBed.inject(NutritionService).unlogMeal).toHaveBeenCalledWith('m1');
      expect(component.snackbar.success).toHaveBeenCalledWith('Marked as incomplete, and taken out of your nutrition log');
    });

    const cooks = (result: boolean | undefined) => {
      const component = bare();
      component.loadMealPlans = vi.fn();
      component.db.getRecipeIngredients.mockReturnValue([{ ingredientId: 'carrot', quantity: 2, unit: 'pcs' }]);
      component.dialog.open.mockReturnValue({ afterClosed: () => of(result) });
      component.toggleCompleted(meal({ completed: false, servings: 2 }));
      return component;
    };

    it('previews what the meal takes before it is marked complete', () => {
      const component = cooks(true);
      expect(component.dialog.open).toHaveBeenCalledWith(
        CookDialog,
        expect.objectContaining({ data: { recipeId: 'r1', meal: { id: 'm1', servings: 2, date: '2026-06-15', mealType: 'dinner' } } })
      );
      expect(component.loadMealPlans).toHaveBeenCalled();
    });

    it('changes nothing when the preview is dismissed', () => {
      const component = cooks(undefined);
      expect(component.mealPlanService.markAsCompleted).not.toHaveBeenCalled();
      expect(component.loadMealPlans).not.toHaveBeenCalled();
    });

    it('needs no preview for a recipe without ingredients', () => {
      const component = bare();
      component.loadMealPlans = vi.fn();
      component.toggleCompleted(meal({ completed: false }));
      expect(component.mealPlanService.markAsCompleted).toHaveBeenCalledWith('m1', true);
      expect(component.dialog.open).not.toHaveBeenCalled();
      expect(component.snackbar.success).toHaveBeenCalledWith('Marked as complete');
    });

    it("leaves a housemate's meal alone and says why", () => {
      const component = bare();
      component.toggleCompleted(meal({ userId: 'u2' }));
      expect(component.mealPlanService.markAsCompleted).not.toHaveBeenCalled();
      expect(component.dialog.open).not.toHaveBeenCalled();
      expect(component.snackbar.info).toHaveBeenCalled();
    });
  });


  describe('getMealIcon / getMealTooltip', () => {
    it('maps known meal types to icons and falls back for unknown ones', () => {
      const component = bare();
      expect(component.getMealIcon('breakfast')).toBe('free_breakfast');
      expect(component.getMealIcon('brunch')).toBe('restaurant');
    });

    it('builds a tooltip with servings and notes when present', () => {
      const component = bare();
      const tooltip = component.getMealTooltip(meal({ servings: 3, notes: 'Extra spicy' } as any));
      expect(tooltip).toBe('Soup (3 servings)\nExtra spicy');
    });

    it('says so when a meal feeds one person', () => {
      const component = bare();
      const tooltip = component.getMealTooltip(meal({ servings: 1, notes: undefined } as any));
      expect(tooltip).toBe('Soup (1 serving)');
    });
  });
});

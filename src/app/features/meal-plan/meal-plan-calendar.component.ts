import { Component, inject, signal, computed, OnInit, DestroyRef, Injector, afterNextRender, ChangeDetectionStrategy } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { BreakpointObserver } from '@angular/cdk/layout';
import { RouterLink } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { MatChipsModule } from '@angular/material/chips';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDividerModule } from '@angular/material/divider';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { PluralService } from '../../core/services/plural.service';
import { PluralPipe } from '../../shared/pipes/plural.pipe';
import { scan } from 'rxjs';
import { MealPlanService, MealPlanWithRecipe } from '../../core/services/meal-plan.service';
import { AuthService } from '../../core/services/auth.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { DataEventsService } from '../../core/services/data-events.service';
import { DbService } from '../../core/services/db.service';
import { UnitConverterService, Unit } from '../../core/services/unit-converter.service';
import { ErrorHandlerService } from '../../core/services/error-handler.service';
import { MealPlanAddDialog } from './meal-plan-add.dialog';
import { ConfirmDialog } from '../../shared/dialogs/confirm/confirm.dialog';
import { LocaleDateAdapter } from '../../core/services/locale-date-adapter';
import { PHONE_QUERY } from '../../core/utils/breakpoints';
import { toLocalDateString } from '../../core/utils/expiry';
import { addDays, addMonths, startOfWeek, weekdayOrder } from '../../core/utils/week';

export type MealPlanView = 'calendar' | 'week' | 'agenda';

interface CalendarDay {
  date: Date;
  dateString: string;
  /** Short weekday in the app language ("lun", "Mon"). */
  weekday: string;
  /** The full date for screen readers ("Wednesday, December 16"). */
  label: string;
  isToday: boolean;
  isCurrentMonth: boolean;
  meals: {
    breakfast: MealPlanWithRecipe[];
    lunch: MealPlanWithRecipe[];
    dinner: MealPlanWithRecipe[];
    snack: MealPlanWithRecipe[];
  };
}

@Component({
  selector: 'pp-meal-plan-calendar',
  standalone: true,
  imports: [
    NgTemplateOutlet,
    RouterLink,
    TranslocoModule,
    PluralPipe,
    MatCardModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatIconModule,
    MatDialogModule,
    MatMenuModule,
    MatChipsModule,
    MatTooltipModule,
    MatDividerModule,
    DragDropModule,
  ],
  templateUrl: './meal-plan-calendar.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./meal-plan-calendar.component.scss'],
})
export class MealPlanCalendarComponent implements OnInit {
  private mealPlanService = inject(MealPlanService);
  private auth = inject(AuthService);
  private dialog = inject(MatDialog);
  private snackbar = inject(SnackbarService);
  private dataEvents = inject(DataEventsService);
  private destroyRef = inject(DestroyRef);
  private injector = inject(Injector);
  private db = inject(DbService);
  private unitConverter = inject(UnitConverterService);
  private errorHandler = inject(ErrorHandlerService);
  private dateAdapter = inject(LocaleDateAdapter);
  private transloco = inject(TranslocoService);
  private plural = inject(PluralService);

  /**
   * Ticks when the app language changes, so names and the week start follow it.
   * `localeChanges` emits `undefined` every time, so count the emissions: a
   * signal set to the same value again would not notify.
   */
  private localeChanged = toSignal(
    this.dateAdapter.localeChanges.pipe(scan(count => count + 1, 0)),
    { initialValue: 0 }
  );

  mealTypes: Array<'breakfast' | 'lunch' | 'dinner' | 'snack'> = [
    'breakfast',
    'lunch',
    'dinner',
    'snack',
  ];

  currentDate = signal(new Date());
  mealPlans = signal<MealPlanWithRecipe[]>([]);
  viewMode = signal<MealPlanView>(
    inject(BreakpointObserver).isMatched(PHONE_QUERY) ? 'week' : 'calendar'
  );

  /** 0 = Sunday, from the app language (Monday for Italian). */
  firstDayOfWeek = computed(() => {
    this.localeChanged();
    return this.dateAdapter.getFirstDayOfWeek();
  });

  /** Column headers for the month grid, starting on the locale's first day. */
  weekDays = computed(() => {
    this.localeChanged();
    const names = this.dateAdapter.getDayOfWeekNames('short');
    return weekdayOrder(this.firstDayOfWeek()).map(i => names[i]);
  });

  currentMonthYear = computed(() => {
    this.localeChanged();
    return this.dateAdapter.format(this.currentDate(), { month: 'long', year: 'numeric' });
  });

  /** First day of the week shown in the week view. */
  weekStart = computed(() => startOfWeek(this.currentDate(), this.firstDayOfWeek()));

  /** The toolbar title: the month, or the week's date range in the week view. */
  title = computed(() => {
    if (this.viewMode() !== 'week') return this.currentMonthYear();
    this.localeChanged();
    const start = this.weekStart();
    return this.dateAdapter.formatRange(start, addDays(start, 6), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  });

  /** The first day of the 6-week month grid. */
  private gridStart = computed(() => {
    const date = this.currentDate();
    return startOfWeek(new Date(date.getFullYear(), date.getMonth(), 1), this.firstDayOfWeek());
  });

  calendarDays = computed(() => {
    const month = this.currentDate().getMonth();
    const start = this.gridStart();
    // 6 weeks (42 days) always cover the month.
    return Array.from({ length: 42 }, (_, i) => this.buildDay(addDays(start, i), month));
  });

  /** The month grid's days in rows of seven, as the grid's ARIA rows. */
  calendarWeeks = computed(() => {
    const days = this.calendarDays();
    return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
  });

  /** The month-grid day that last had keyboard focus. */
  activeDay = signal<string | null>(null);

  /** The one month-grid day in the Tab order: the last one used, else today, else the 1st. */
  tabStopDay = computed(() => {
    const days = this.calendarDays();
    const active = days.find(d => d.dateString === this.activeDay());
    const inMonth = days.filter(d => d.isCurrentMonth);
    return (active ?? inMonth.find(d => d.isToday) ?? inMonth[0]).dateString;
  });

  /** The seven days of the week view, empty ones included so each can take a meal. */
  weekViewDays = computed(() => {
    const start = this.weekStart();
    return Array.from({ length: 7 }, (_, i) => this.buildDay(addDays(start, i)));
  });

  // Agenda view: all days in current month that have at least one meal
  agendaDays = computed(() =>
    this.calendarDays().filter(
      d =>
        d.isCurrentMonth &&
        d.meals.breakfast.length +
          d.meals.lunch.length +
          d.meals.dinner.length +
          d.meals.snack.length >
          0
    )
  );

  ngOnInit(): void {
    this.loadMealPlans();
    this.dataEvents
      .on('meal_plans', 'recipes')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadMealPlans());
    // A language applied after start-up can move the week start, and with it the
    // days shown. This subscribes after `localeChanged`, so the range is fresh here.
    this.dateAdapter.localeChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadMealPlans());
  }

  /**
   * Loads every day the current view shows: the week, or the whole 6-week grid,
   * so the leading and trailing days of the month grid show their meals too.
   */
  loadMealPlans(): void {
    const [start, end] =
      this.viewMode() === 'week'
        ? [this.weekStart(), addDays(this.weekStart(), 6)]
        : [this.gridStart(), addDays(this.gridStart(), 41)];
    const plans = this.mealPlanService.getPlanForDateRange(
      toLocalDateString(start),
      toLocalDateString(end)
    );
    this.mealPlans.set(plans);
  }

  setViewMode(mode: MealPlanView): void {
    const today = new Date();
    const date = this.currentDate();
    // Opening the week view on the month that holds today shows this week, not the 1st.
    if (mode === 'week' && date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth()) {
      this.currentDate.set(today);
    }
    this.viewMode.set(mode);
    this.loadMealPlans();
  }

  /** Back one week in the week view, one month otherwise. */
  previous(): void {
    this.step(-1);
  }

  /** Forward one week in the week view, one month otherwise. */
  next(): void {
    this.step(1);
  }

  private step(direction: 1 | -1): void {
    const date = this.currentDate();
    this.currentDate.set(
      this.viewMode() === 'week'
        ? addDays(date, 7 * direction)
        : new Date(date.getFullYear(), date.getMonth() + direction, 1)
    );
    this.loadMealPlans();
  }

  goToToday(): void {
    this.currentDate.set(new Date());
    this.loadMealPlans();
  }

  /**
   * Arrow keys, Home, End, Page Up and Page Down in the month grid, as in the
   * datepicker. A day in another month shows that month, and keeps the focus.
   */
  moveByKey(event: KeyboardEvent, day: CalendarDay): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = this.dayForKey(event.key, day.date);
    if (!target) return;
    event.preventDefault();

    const shown = this.currentDate();
    if (target.getMonth() !== shown.getMonth() || target.getFullYear() !== shown.getFullYear()) {
      this.currentDate.set(target);
      this.loadMealPlans();
    }
    const dateString = toLocalDateString(target);
    this.activeDay.set(dateString);

    // The day's button may only exist once the new month has rendered.
    const grid = (event.currentTarget as HTMLElement).closest('.calendar-grid');
    afterNextRender(() => grid?.querySelector<HTMLElement>(`[data-day="${dateString}"]`)?.focus(), {
      injector: this.injector,
    });
  }

  private dayForKey(key: string, date: Date): Date | null {
    const weekStart = startOfWeek(date, this.firstDayOfWeek());
    switch (key) {
      case 'ArrowLeft':
        return addDays(date, -1);
      case 'ArrowRight':
        return addDays(date, 1);
      case 'ArrowUp':
        return addDays(date, -7);
      case 'ArrowDown':
        return addDays(date, 7);
      case 'Home':
        return weekStart;
      case 'End':
        return addDays(weekStart, 6);
      case 'PageUp':
        return addMonths(date, -1);
      case 'PageDown':
        return addMonths(date, 1);
      default:
        return null;
    }
  }

  openAddDialog(date = toLocalDateString(new Date())): void {
    this.dialog
      .open(MealPlanAddDialog, {
        maxWidth: '500px',
        width: '95vw',
        data: { date },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(result => {
        if (result) this.snackbar.success(this.transloco.translate('mealPlan.mealAdded'));
      });
  }

  addMealToSlot(dateString: string, mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack'): void {
    this.dialog
      .open(MealPlanAddDialog, {
        maxWidth: '500px',
        width: '95vw',
        data: { date: dateString, mealType },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(result => {
        if (result) this.snackbar.success(this.transloco.translate('mealPlan.mealAdded'));
      });
  }

  editMeal(meal: MealPlanWithRecipe): void {
    this.dialog
      .open(MealPlanAddDialog, {
        maxWidth: '500px',
        width: '95vw',
        data: { mealPlan: meal },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(result => {
        if (result) this.snackbar.success(this.transloco.translate('mealPlan.mealUpdated'));
      });
  }

  toggleCompleted(meal: MealPlanWithRecipe): void {
    const isCompleting = !meal.completed;

    // Marking incomplete: no deduction prompt
    if (!isCompleting) {
      this.mealPlanService.markAsCompleted(meal.id, false);
      this.loadMealPlans();
      this.snackbar.success(this.transloco.translate('mealPlan.markedIncomplete'));
      return;
    }

    // Marking complete: ask to deduct from inventory
    this.dialog
      .open(ConfirmDialog, {
        data: {
          title: this.transloco.translate('mealPlan.deductTitle'),
          message: this.transloco.translate('mealPlan.deductMessage', { name: meal.recipeName }),
          confirmLabel: this.transloco.translate('mealPlan.deductConfirm'),
          cancelLabel: this.transloco.translate('mealPlan.deductSkip'),
          icon: 'remove_shopping_cart',
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(shouldDeduct => {
        this.mealPlanService.markAsCompleted(meal.id, true);
        this.loadMealPlans();
        if (shouldDeduct) {
          this.deductIngredients(meal);
        } else {
          this.snackbar.success(this.transloco.translate('mealPlan.markedComplete'));
        }
      });
  }

  private deductIngredients(meal: MealPlanWithRecipe): void {
    try {
      const recipeIngredients = this.db.getRecipeIngredients(meal.recipeId);

      if (recipeIngredients.length === 0) {
        this.snackbar.success(this.transloco.translate('mealPlan.noIngredientsToDeduct'));
        return;
      }

      let deducted = 0;
      let skipped = 0;
      const now = new Date().toISOString();

      for (const ri of recipeIngredients) {
        const servings = meal.servings ?? 1;
        let remaining = ri.quantity * servings;
        const neededUnit = ri.unit as Unit;

        // Fetch inventory rows ordered by earliest expiry first (FIFO)
        const invRows = this.db.getInventoryForIngredient(ri.ingredientId);

        let fullyDeducted = false;

        for (const inv of invRows) {
          if (remaining <= 0) {
            fullyDeducted = true;
            break;
          }

          // A housemate's stock is read-only; leave it for them to update.
          if (!this.db.canModify(inv)) continue;

          const invUnit = inv.unit as Unit;
          const invInRecipeUnit = this.unitConverter.convert(inv.quantity, invUnit, neededUnit);
          if (invInRecipeUnit === null) continue; // Incompatible units — skip this row

          if (invInRecipeUnit >= remaining) {
            // This row covers the rest
            const deductInInvUnit = this.unitConverter.convert(remaining, neededUnit, invUnit);
            if (deductInInvUnit === null) continue;
            const newQty = Math.max(0, inv.quantity - deductInInvUnit);
            this.db.setInventoryQuantity(inv.id, newQty, now);
            remaining = 0;
            fullyDeducted = true;
            break;
          } else {
            // Partially deplete this row
            remaining -= invInRecipeUnit;
            this.db.setInventoryQuantity(inv.id, 0, now);
          }
        }

        if (fullyDeducted || remaining <= 0) {
          deducted++;
        } else {
          skipped++;
        }
      }

      this.dataEvents.emit('inventory', 'update');

      if (skipped === 0) {
        this.snackbar.success(this.plural.translate('mealPlan.deducted', deducted));
      } else {
        this.snackbar.warning(this.transloco.translate('mealPlan.deductedPartial', { deducted, skipped }));
      }
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('mealPlan.failedDeduct'));
    }
  }

  deleteMeal(meal: MealPlanWithRecipe): void {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          title: this.transloco.translate('mealPlan.removeTitle'),
          message: this.transloco.translate('mealPlan.removeMessage', { name: meal.recipeName }),
          confirmColor: 'warn',
          icon: 'delete',
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => {
        if (!ok) return;
        this.mealPlanService.removeMeal(meal.id);
        this.dataEvents.emit('meal_plans', 'delete', meal.id);
        this.loadMealPlans();
        this.snackbar.success(this.transloco.translate('mealPlan.mealRemoved'));
      });
  }

  getMealIcon(mealType: string): string {
    const icons: Record<string, string> = {
      breakfast: 'free_breakfast',
      lunch: 'lunch_dining',
      dinner: 'dinner_dining',
      snack: 'cookie',
    };
    return icons[mealType] || 'restaurant';
  }

  getMealTooltip(meal: MealPlanWithRecipe): string {
    const name = meal.recipeName || this.transloco.translate('mealPlan.unknownRecipe');
    const servings = meal.servings > 1 ? ` (${this.plural.translate('mealPlan.servingsCount', meal.servings)})` : '';
    return `${name}${servings}${meal.notes ? `\n${meal.notes}` : ''}`;
  }

  private buildDay(date: Date, month?: number): CalendarDay {
    this.localeChanged();
    const dateString = toLocalDateString(date);
    const dayPlans = this.mealPlans().filter(plan => plan.date === dateString);
    return {
      date,
      dateString,
      weekday: this.dateAdapter.format(date, { weekday: 'short' }),
      label: this.dateAdapter.format(date, { weekday: 'long', day: 'numeric', month: 'long' }),
      isToday: dateString === toLocalDateString(new Date()),
      isCurrentMonth: month === undefined || date.getMonth() === month,
      meals: {
        breakfast: dayPlans.filter(p => p.mealType === 'breakfast'),
        lunch: dayPlans.filter(p => p.mealType === 'lunch'),
        dinner: dayPlans.filter(p => p.mealType === 'dinner'),
        snack: dayPlans.filter(p => p.mealType === 'snack'),
      },
    };
  }
}

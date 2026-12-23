import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { of } from 'rxjs';
import { DataEventsService } from '../../core/services/data-events.service';
import { NutritionService } from '../../core/services/nutrition.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { translocoTesting } from '../../../testing/transloco-testing';
import { NutritionLogComponent } from './nutrition-log.component';

describe('NutritionLogComponent', () => {
  const nutrition = { entries: vi.fn(), deleteLog: vi.fn() };
  const snackbar = { success: vi.fn() };
  const dialog = { open: vi.fn() };
  const soup = { id: 'a', recipeName: 'Soup', mealType: 'lunch', servings: 1.5, totalKcal: 1234.4 };

  beforeEach(() => vi.resetAllMocks());

  function render(entries: unknown[]) {
    nutrition.entries.mockReturnValue(entries);
    TestBed.configureTestingModule({
      imports: [NutritionLogComponent, MatIconTestingModule, translocoTesting()],
      providers: [
        { provide: NutritionService, useValue: nutrition },
        { provide: SnackbarService, useValue: snackbar },
        { provide: MatDialog, useValue: dialog },
      ],
    });
    const fixture = TestBed.createComponent(NutritionLogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, text: () => el.textContent!.replace(/\s+/g, ' ') };
  }

  it("lists today's meals, also one whose recipe is gone", () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 5, 23, 30), toFake: ['Date'] });
    try {
      const { text } = render([
        soup,
        { ...soup, id: 'b', recipeName: null, mealType: 'snack', servings: 1 },
      ]);
      expect(nutrition.entries).toHaveBeenCalledWith('2026-01-05');
      expect(text()).toContain('Soup Lunch · 1.5 servings · 1,234 kcal');
      expect(text()).toContain('Unknown Snack · 1 serving ·');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says how to log a meal when there is none, and follows the log', () => {
    const { fixture, text } = render([]);
    expect(text()).toContain('Log what I ate');
    nutrition.entries.mockReturnValue([soup]);
    TestBed.inject(DataEventsService).emit('nutrition_logs', 'create');
    fixture.detectChanges();
    expect(text()).toContain('Soup');
    expect(text()).not.toContain('Log what I ate');
  });

  it.each([
    [true, 1],
    [false, 0],
  ])('removes an entry only when that is confirmed: %s', (answer, times) => {
    dialog.open.mockReturnValue({ afterClosed: () => of(answer) });
    const { el } = render([soup]);
    el.querySelector<HTMLButtonElement>('button[aria-label="Remove Soup from the log"]')!.click();
    expect(nutrition.deleteLog).toHaveBeenCalledTimes(times);
    expect(snackbar.success).toHaveBeenCalledTimes(times);
    if (answer) expect(nutrition.deleteLog).toHaveBeenCalledWith('a');
  });
});

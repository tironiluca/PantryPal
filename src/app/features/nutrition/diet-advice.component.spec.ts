import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { DietAdviceComponent } from './diet-advice.component';
import { DietAdviceService } from '../../core/services/diet-advice.service';
import { NutritionService } from '../../core/services/nutrition.service';
import { TranslocoService } from '@jsverse/transloco';
import { translocoTesting } from '../../../testing/transloco-testing';
import { DataEventsService } from '../../core/services/data-events.service';

describe('DietAdviceComponent', () => {
  let fixture: ComponentFixture<DietAdviceComponent>;
  let component: DietAdviceComponent;
  let adviceSpy: { generateAdvice: ReturnType<typeof vi.fn> };
  let nutritionSpy: { getGoals: ReturnType<typeof vi.fn>; getDailyNutrition: ReturnType<typeof vi.fn> };

  async function setup() {
    await TestBed.configureTestingModule({
      imports: [
        DietAdviceComponent,
        MatIconTestingModule,
        translocoTesting(),
      ],
      providers: [
        { provide: DietAdviceService, useValue: adviceSpy },
        { provide: NutritionService, useValue: nutritionSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DietAdviceComponent);
    component = fixture.componentInstance;
  }

  it('recomputes the advice when synced recipe data changes', async () => {
    const advice = (recipeName: string) => ({
      remainingKcal: 500, remainingProtein: 20, remainingCarbs: 50, remainingFat: 10, insights: [], mealTypeRecommendation: 'dinner',
      suggestedRecipes: [{ recipeId: 'r1', recipeName, perServing: false, energyKcal: 300, proteinG: 20, carbsG: 2, fatG: 15, fitScore: 80, pantryPercent: 100 }],
    });
    nutritionSpy = { getGoals: vi.fn().mockReturnValue({ dailyKcalGoal: 2000 }), getDailyNutrition: vi.fn().mockReturnValue({}) };
    adviceSpy = { generateAdvice: vi.fn().mockReturnValue(advice('Omelette')) };
    await setup();
    fixture.detectChanges();
    adviceSpy.generateAdvice.mockReturnValue(advice('Frittata'));

    TestBed.inject(DataEventsService).emit('recipes', 'sync');
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Frittata');
    expect(fixture.nativeElement.textContent).not.toContain('per serving'); // The recipe does not say how many it makes.
  });

  it('shows a prompt to set goals when none exist', async () => {
    nutritionSpy = { getGoals: vi.fn().mockReturnValue(null), getDailyNutrition: vi.fn() };
    adviceSpy = { generateAdvice: vi.fn() };
    await setup();
    fixture.detectChanges();

    expect(component.hasGoals()).toBe(false);
    expect(component.advice()).toBeNull();
    expect(nutritionSpy.getDailyNutrition).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('.no-goals')).toBeTruthy();
  });

  it('gives advice as soon as the first goals are set', async () => {
    nutritionSpy = { getGoals: vi.fn().mockReturnValue(null), getDailyNutrition: vi.fn().mockReturnValue({}) };
    adviceSpy = { generateAdvice: vi.fn().mockReturnValue({ insights: [], suggestedRecipes: [] }) };
    await setup();
    fixture.detectChanges();
    nutritionSpy.getGoals.mockReturnValue({ dailyKcalGoal: 2000 });

    TestBed.inject(DataEventsService).emit('nutrition_goals', 'create');
    fixture.detectChanges();

    expect(component.hasGoals()).toBe(true);
    expect(fixture.nativeElement.querySelector('.no-goals')).toBeNull();
  });

  it('generates advice from today\'s summary when goals exist', async () => {
    const goals = { dailyKcalGoal: 2000, proteinGoal: 100, carbsGoal: 250, fatGoal: 70 };
    const summary = { totalKcal: 1500 };
    const advice = {
      remainingKcal: 500,
      remainingProtein: 20,
      remainingCarbs: 50,
      remainingFat: 10,
      suggestedRecipes: [
        { recipeId: 'r1', recipeName: 'Omelette', perServing: true, energyKcal: 300, proteinG: 20, carbsG: 2, fatG: 15, fitScore: 80, pantryPercent: 100 },
      ],
      insights: [{ key: 'nutrition.tips.caloriesLeft', params: { kcal: 500 } }],
      mealTypeRecommendation: 'dinner' as const,
    };
    nutritionSpy = { getGoals: vi.fn().mockReturnValue(goals), getDailyNutrition: vi.fn().mockReturnValue(summary) };
    adviceSpy = { generateAdvice: vi.fn().mockReturnValue(advice) };
    await setup();
    fixture.detectChanges();

    expect(component.hasGoals()).toBe(true);
    expect(nutritionSpy.getDailyNutrition).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(adviceSpy.generateAdvice).toHaveBeenCalledWith(summary, goals);
    expect(component.advice()).toEqual(advice);
    expect(fixture.nativeElement.textContent).toContain('Omelette');
    expect(fixture.nativeElement.textContent).toContain('You still have 500 kcal left for today.');

    // The insight is a key, so it follows a language switch.
    TestBed.inject(TranslocoService).setActiveLang('it');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ti restano ancora 500 kcal per oggi.');
  });

  describe('getFitClass', () => {
    beforeEach(async () => {
      nutritionSpy = { getGoals: vi.fn().mockReturnValue(null), getDailyNutrition: vi.fn() };
      adviceSpy = { generateAdvice: vi.fn() };
      await setup();
    });

    it('returns fit-high for a score of 70 or above', () => {
      expect(component.getFitClass(70)).toBe('fit-high');
      expect(component.getFitClass(95)).toBe('fit-high');
    });

    it('returns fit-mid for a score between 40 and 69', () => {
      expect(component.getFitClass(40)).toBe('fit-mid');
      expect(component.getFitClass(69)).toBe('fit-mid');
    });

    it('returns fit-low for a score below 40', () => {
      expect(component.getFitClass(0)).toBe('fit-low');
      expect(component.getFitClass(39)).toBe('fit-low');
    });
  });
});

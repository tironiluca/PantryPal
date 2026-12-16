import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { UseItUpBannerComponent } from './use-it-up-banner.component';
import { DietAdviceService } from '../../../core/services/diet-advice.service';
import { translocoTesting } from '../../../../testing/transloco-testing';
import { DataEventsService } from '../../../core/services/data-events.service';

describe('UseItUpBannerComponent', () => {
  let fixture: ComponentFixture<UseItUpBannerComponent>;
  let component: UseItUpBannerComponent;
  let dietAdviceSpy: { getUseItUpSuggestions: ReturnType<typeof vi.fn> };

  async function setup() {
    await TestBed.configureTestingModule({
      imports: [
        UseItUpBannerComponent,
        MatIconTestingModule,
        translocoTesting(),
      ],
      providers: [provideRouter([]), { provide: DietAdviceService, useValue: dietAdviceSpy }],
    }).compileComponents();

    fixture = TestBed.createComponent(UseItUpBannerComponent);
    component = fixture.componentInstance;
  }

  it('shows a banner with expiring items and matched recipes', async () => {
    dietAdviceSpy = {
      getUseItUpSuggestions: vi.fn().mockReturnValue({
        expiringItems: [{ id: 'i1', name: 'Milk', expiry: '2026-01-01', daysLeft: 1 }],
        matchedRecipes: [{ recipeId: 'r1', recipeName: 'Pancakes', matchCount: 1 }],
      }),
    };
    await setup();
    fixture.detectChanges();

    expect(component.suggestion()).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Milk');
    expect(fixture.nativeElement.textContent).toContain('Pancakes');
  });

  it('stays hidden when there are no expiring items', async () => {
    dietAdviceSpy = {
      getUseItUpSuggestions: vi.fn().mockReturnValue({ expiringItems: [], matchedRecipes: [] }),
    };
    await setup();
    fixture.detectChanges();

    expect(component.suggestion()).toBeNull();
    expect(fixture.nativeElement.querySelector('.use-it-up-banner')).toBeNull();
  });

  it('silently skips when the lookup throws', async () => {
    dietAdviceSpy = { getUseItUpSuggestions: vi.fn().mockImplementation(() => { throw new Error('db not ready'); }) };
    await setup();
    expect(() => fixture.detectChanges()).not.toThrow();
    expect(component.suggestion()).toBeNull();
  });

  describe('after a sync or an edit elsewhere', () => {
    const milk = { expiringItems: [{ id: 'i1', name: 'Milk', expiry: '2026-01-01', daysLeft: 1 }], matchedRecipes: [] };
    const none = { expiringItems: [], matchedRecipes: [] };
    const emit = () => TestBed.inject(DataEventsService).emit('inventory', 'sync');

    it('shows newly expiring items, then hides when none are left', async () => {
      dietAdviceSpy = { getUseItUpSuggestions: vi.fn().mockReturnValue(none) };
      await setup();
      fixture.detectChanges();

      dietAdviceSpy.getUseItUpSuggestions.mockReturnValue(milk);
      emit();
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Milk');

      dietAdviceSpy.getUseItUpSuggestions.mockReturnValue(none);
      emit();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.use-it-up-banner')).toBeNull();
    });

    it('stays dismissed', async () => {
      dietAdviceSpy = { getUseItUpSuggestions: vi.fn().mockReturnValue(milk) };
      await setup();
      fixture.detectChanges();
      component.dismiss();

      emit();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.use-it-up-banner')).toBeNull();
    });
  });

  it('dismisses the banner and hides it', async () => {
    dietAdviceSpy = {
      getUseItUpSuggestions: vi.fn().mockReturnValue({
        expiringItems: [{ id: 'i1', name: 'Milk', expiry: '2026-01-01', daysLeft: -1 }],
        matchedRecipes: [],
      }),
    };
    await setup();
    fixture.detectChanges();

    component.dismiss();
    fixture.detectChanges();

    expect(component.dismissed()).toBe(true);
    expect(fixture.nativeElement.querySelector('.use-it-up-banner')).toBeNull();
  });

  it('marks an expired item distinctly from one still within the window', async () => {
    dietAdviceSpy = {
      getUseItUpSuggestions: vi.fn().mockReturnValue({
        expiringItems: [{ id: 'i1', name: 'Yogurt', expiry: '2020-01-01', daysLeft: -2 }],
        matchedRecipes: [],
      }),
    };
    await setup();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.expiry-expired')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.expiry-warning')).toBeNull();
  });

  it('words the days left like the inventory chips', async () => {
    dietAdviceSpy = {
      getUseItUpSuggestions: vi.fn().mockReturnValue({
        expiringItems: [
          { id: 'a', name: 'Milk', expiry: 'x', daysLeft: 0 },
          { id: 'b', name: 'Eggs', expiry: 'x', daysLeft: 1 },
          { id: 'c', name: 'Spinach', expiry: 'x', daysLeft: 3 },
        ],
        matchedRecipes: [],
      }),
    };
    await setup();
    fixture.detectChanges();

    const chips = [...fixture.nativeElement.querySelectorAll('mat-chip')].map((c: HTMLElement) => c.textContent!.replace(/\s+/g, ' ').trim());
    expect(chips).toEqual(['Milk · Today', 'Eggs · 1 day', 'Spinach · 3 days']);
  });

  it('shows the days left without a stray separator when the name is missing', async () => {
    dietAdviceSpy = {
      getUseItUpSuggestions: vi.fn().mockReturnValue({
        expiringItems: [{ id: 'a', name: null, expiry: 'x', daysLeft: 2 }],
        matchedRecipes: [],
      }),
    };
    await setup();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('mat-chip').textContent.trim()).toBe('2 days');
  });
});

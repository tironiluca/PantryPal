import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { TranslocoService } from '@jsverse/transloco';
import { DataEventsService } from '../../core/services/data-events.service';
import { SyncFailure, SyncService, SyncStatus } from '../../core/services/sync.service';
import { translocoTesting } from '../../../testing/transloco-testing';
import { SyncSettingsComponent } from './sync-settings.component';

describe('SyncSettingsComponent', () => {
  const AT = '2026-12-22T10:30:00.000Z';
  let unsynced: Record<string, number>;
  let lastComplete: string | null;
  let sync: ReturnType<typeof syncMock>;

  function syncMock() {
    return {
      syncStatus: signal<SyncStatus>('idle'),
      isSyncing: signal(false),
      lastSyncTime: signal<Date | null>(null),
      failures: signal<SyncFailure[]>([]),
      lastCompleteSync: () => lastComplete,
      getSyncStats: () => ({
        unsyncedCount: Object.values(unsynced).reduce((a, b) => a + b, 0),
        lastSyncTime: null,
        tables: Object.fromEntries(
          Object.entries(unsynced).map(([table, n]) => [
            table,
            { total: n, unsynced: n, deleted: 0 },
          ])
        ),
      }),
      syncNow: vi.fn().mockResolvedValue(undefined),
    };
  }

  function render() {
    TestBed.configureTestingModule({
      imports: [SyncSettingsComponent, MatIconTestingModule, translocoTesting()],
      providers: [{ provide: SyncService, useValue: sync }],
    });
    const fixture = TestBed.createComponent(SyncSettingsComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const clean = (node: Element | null) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    return {
      fixture,
      el,
      state: () => clean(el.querySelector('.state > div')),
      areas: () =>
        [...el.querySelectorAll('.areas li')].map(li => [...li.children].map(clean).join(' ')),
      button: () => el.querySelector('button') as HTMLButtonElement,
    };
  }

  function setOnline(value: boolean) {
    Object.defineProperty(navigator, 'onLine', { value, configurable: true });
  }

  beforeEach(() => {
    unsynced = {};
    lastComplete = AT;
    sync = syncMock();
    setOnline(true);
  });

  afterEach(() => setOnline(true));

  it('says everything is saved, and when the last complete sync was', () => {
    const { state, areas, el } = render();
    expect(state()).toBe('Everything here is saved to your account.');
    expect(areas()).toEqual([]);
    expect(el.textContent).toMatch(/Last complete sync: Dec 22, 2026/);
    expect(el.textContent).toContain('Nutrition goals and logs are kept on this device only.');
  });

  it('does not claim anything is saved before the first complete sync', () => {
    lastComplete = null;
    const { state, el } = render();
    expect(state()).toBe("This device hasn't finished a sync yet.");
    expect(el.textContent).not.toContain('Last complete sync');
  });

  it('counts the waiting changes by area, and follows edits', () => {
    unsynced = { inventory: 2, ingredients: 1, ingredient_categories: 1, recipes: 0 };
    const { fixture, state, areas } = render();
    expect(state()).toBe('4 changes are only on this device so far.');
    expect(areas()).toEqual(['Inventory 2 waiting', 'Ingredients 2 waiting']);

    unsynced = { inventory: 1 };
    TestBed.inject(DataEventsService).emit('inventory', 'update');
    fixture.detectChanges();
    expect(state()).toBe('1 change is only on this device so far.');
    expect(areas()).toEqual(['Inventory 1 waiting']);
  });

  it('names what failed and why, counting ingredient lines as part of the recipe', () => {
    unsynced = { recipes: 1 };
    sync.failures.set([
      { table: 'recipe_ingredients', reason: 'refused' },
      { table: 'meal_plans', reason: 'network' },
    ]);
    const { state, areas } = render();
    expect(state()).toContain("The last sync didn't finish.");
    expect(areas()).toEqual([
      'Recipes 1 waiting The server refused the data. If this keeps happening, download a backup below.',
      "Meal Plan Couldn't reach the server. It will try again.",
    ]);
  });

  it('shows a sync that stopped before any table', () => {
    sync.failures.set([{ table: null, reason: 'signedOut' }]);
    expect(render().areas()).toEqual([
      'Sync Your sign-in has expired. Sign out and sign in again.',
    ]);
  });

  it('says it is offline even before a sync was tried, and follows the connection', () => {
    setOnline(false);
    const { fixture, state } = render();
    expect(state()).toContain("You're offline.");

    setOnline(true);
    window.dispatchEvent(new Event('online'));
    fixture.detectChanges();
    expect(state()).toBe('Everything here is saved to your account.');
  });

  it('starts a sync the user asked for, and waits for a running one', () => {
    const { fixture, button, state } = render();
    button().click();
    expect(sync.syncNow).toHaveBeenCalledWith({ manual: true });

    sync.isSyncing.set(true);
    fixture.detectChanges();
    expect(button().disabled).toBe(true);
    expect(state()).toBe('Syncing...');
  });

  it('follows a language switch', () => {
    const { fixture, state, el } = render();
    TestBed.inject(TranslocoService).setActiveLang('it');
    fixture.detectChanges();
    expect(state()).toBe('Tutto ciò che è qui è salvato nel tuo account.');
    expect(el.textContent).toMatch(/Ultima sincronizzazione completa: 22 dic 2026/);
  });
});

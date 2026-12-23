import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent, merge } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule } from '@jsverse/transloco';
import { DataEventsService, DataTable } from '../../core/services/data-events.service';
import { SyncFailureReason, SyncService } from '../../core/services/sync.service';
import { DateTimePipe } from '../../shared/pipes/number.pipe';
import { PluralPipe } from '../../shared/pipes/plural.pipe';

/** The synced tables as the user knows them. A recipe's ingredient lines are part of the recipe. */
const AREAS: ReadonlyArray<{ label: string; tables: readonly DataTable[] }> = [
  { label: 'home.inventory', tables: ['inventory'] },
  { label: 'home.ingredients', tables: ['ingredients', 'ingredient_categories'] },
  { label: 'home.recipes', tables: ['recipes', 'recipe_ingredients'] },
  { label: 'home.mealPlan', tables: ['meal_plans'] },
];

export interface SyncArea {
  label: string;
  waiting: number;
  reason: SyncFailureReason | null;
}

/** The Settings card that says whether the user's data is safe in their account (F2). */
@Component({
  standalone: true,
  selector: 'pp-sync-settings',
  imports: [
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    TranslocoModule,
    DateTimePipe,
    PluralPipe,
  ],
  templateUrl: './sync-settings.component.html',
  styleUrls: ['./sync-settings.component.scss'],
})
export class SyncSettingsComponent {
  readonly sync = inject(SyncService);

  /** Bumped on every local data change: the counts are read from the database, not from a signal. */
  private readonly localChanges = signal(0);

  /** Not taken from the sync status: a page opened offline has not tried to sync yet. */
  private readonly online = signal(navigator.onLine);

  private readonly stats = computed(() => {
    this.sync.syncStatus();
    this.localChanges();
    return this.sync.getSyncStats();
  });

  readonly waiting = computed(() => this.stats().unsyncedCount);

  readonly lastComplete = computed(() => {
    this.sync.lastSyncTime();
    return this.sync.lastCompleteSync();
  });

  /** Only the areas with something to say: changes waiting, or a failure in the last sync. */
  readonly areas = computed<SyncArea[]>(() => {
    const { tables } = this.stats();
    const failures = this.sync.failures();
    const areas: SyncArea[] = AREAS.map(area => ({
      label: area.label,
      waiting: area.tables.reduce((sum, table) => sum + (tables[table]?.unsynced ?? 0), 0),
      reason: failures.find(f => f.table !== null && area.tables.includes(f.table))?.reason ?? null,
    }));
    const general = failures.find(f => f.table === null);
    if (general) areas.push({ label: 'sync.panel.general', waiting: 0, reason: general.reason });
    return areas.filter(area => area.waiting > 0 || area.reason);
  });

  readonly state = computed<'syncing' | 'offline' | 'failed' | 'waiting' | 'saved' | 'never'>(
    () => {
      if (this.sync.isSyncing()) return 'syncing';
      if (!this.online()) return 'offline';
      if (this.sync.failures().length > 0) return 'failed';
      if (this.waiting() > 0) return 'waiting';
      return this.lastComplete() ? 'saved' : 'never';
    }
  );

  readonly icon = computed(
    () =>
      ({
        syncing: 'sync',
        offline: 'cloud_off',
        failed: 'sync_problem',
        waiting: 'cloud_upload',
        saved: 'cloud_done',
        never: 'cloud_queue',
      })[this.state()]
  );

  constructor() {
    inject(DataEventsService)
      .on(
        'ingredients',
        'ingredient_categories',
        'inventory',
        'recipes',
        'recipe_ingredients',
        'meal_plans'
      )
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.localChanges.update(n => n + 1));
    merge(fromEvent(window, 'online'), fromEvent(window, 'offline'))
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.online.set(navigator.onLine));
  }

  syncNow(): void {
    void this.sync.syncNow({ manual: true });
  }
}

import { Component, inject, computed, signal, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatBadgeModule } from '@angular/material/badge';
import { AuthService } from '../../../core/services/auth.service';
import { SyncService } from '../../../core/services/sync.service';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { PluralService } from '../../../core/services/plural.service';
import { DataEventsService } from '../../../core/services/data-events.service';

@Component({
  selector: 'pp-sync-status',
  standalone: true,
  imports: [
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    MatBadgeModule,
    TranslocoModule,
  ],
  templateUrl: './sync-status.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./sync-status.component.scss'],
})
export class SyncStatusComponent {
  auth = inject(AuthService);
  syncService = inject(SyncService);
  private transloco = inject(TranslocoService);
  private plural = inject(PluralService);

  isAuthenticated = this.auth.isAuthenticated;

  /** Bumped on every local data change, so the unsynced count follows edits. */
  private readonly localChanges = signal(0);

  /**
   * getSyncStats() reads the database, not a signal, so on its own this computed
   * would never update and the badge kept showing changes that had synced (U3).
   * Recount whenever the sync status, the last sync time or the local data changes.
   */
  syncStats = computed(() => {
    this.syncService.syncStatus();
    this.syncService.lastSyncTime();
    this.localChanges();
    return this.syncService.getSyncStats();
  });

  constructor() {
    inject(DataEventsService)
      .on('ingredients', 'ingredient_categories', 'inventory', 'recipes', 'recipe_ingredients', 'meal_plans', 'nutrition_logs', 'nutrition_goals')
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.localChanges.update(n => n + 1));
  }
  unsyncedCount = computed(() => this.syncStats().unsyncedCount);

  syncIcon = computed(() => {
    const status = this.syncService.syncStatus();

    switch (status) {
      case 'syncing':
        return 'sync';
      case 'success':
        return 'cloud_done';
      case 'error':
        return 'cloud_off';
      case 'offline':
        return 'cloud_off';
      default:
        return this.unsyncedCount() > 0 ? 'cloud_upload' : 'cloud_done';
    }
  });

  /**
   * Tooltip and accessible name of the sync button (U3: it had no label but its tooltip).
   * A method, not a computed: a translation is not a signal, so a computed kept the old language.
   */
  tooltipText(): string {
    const status = this.syncService.syncStatus();
    const lastSync = this.syncService.lastSyncTime();
    const unsynced = this.unsyncedCount();
    const t = (key: string, params?: Record<string, unknown>) => this.transloco.translate(`sync.${key}`, params);

    if (this.syncService.isSyncing()) {
      return t('syncing');
    }

    switch (status) {
      case 'error':
        return t('syncFailed');
      case 'offline':
        return t('offline');
      case 'success':
        return lastSync ? t('lastSyncedAgo', { ago: this.getTimeAgo(lastSync) }) : t('synced');
      default:
        return unsynced > 0 ? this.plural.translate('sync.unsynced', unsynced) : t('clickToSync');
    }
  }

  async onSyncClick(): Promise<void> {
    await this.syncService.syncNow({ manual: true });
  }

  private getTimeAgo(date: Date): string {
    const seconds = Math.floor((new Date().getTime() - date.getTime()) / 1000);

    const t = (key: string) => this.transloco.translate(`sync.${key}`);
    if (seconds < 60) {
      return t('justNow');
    }

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) {
      return `${minutes}${t('minsAgo')}`;
    }

    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
      return `${hours}${t('hoursAgo')}`;
    }

    const days = Math.floor(hours / 24);
    return `${days}${t('daysAgo')}`;
  }
}

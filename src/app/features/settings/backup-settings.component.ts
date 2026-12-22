import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { BackupService, RestoreNeedsSyncError, RestoreResult } from '../../core/services/backup.service';
import { ErrorHandlerService } from '../../core/services/error-handler.service';
import { PluralService } from '../../core/services/plural.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { BackupError } from '../../core/utils/backup-format';

/** The Settings card that saves the user's data to a file and adds it back (F5). */
@Component({
  standalone: true,
  selector: 'pp-backup-settings',
  imports: [MatButtonModule, MatCardModule, MatIconModule, TranslocoModule],
  templateUrl: './backup-settings.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./backup-settings.component.scss'],
})
export class BackupSettingsComponent {
  private backup = inject(BackupService);
  private snackbar = inject(SnackbarService);
  private errorHandler = inject(ErrorHandlerService);
  private transloco = inject(TranslocoService);
  private plural = inject(PluralService);

  readonly restoring = signal(false);

  download(): void {
    try {
      this.backup.download();
      this.snackbar.success(this.transloco.translate('backup.downloaded'));
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('backup.downloadFailed'));
    }
  }

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.restoring.set(true);
    try {
      this.snackbar.success(this.summary(await this.backup.restore(file)));
    } catch (error) {
      const context = 'Restore';
      if (error instanceof BackupError) {
        this.errorHandler.handleWithMessage(error, this.transloco.translate(`backup.problem.${error.problem}`), context);
      } else if (error instanceof RestoreNeedsSyncError) {
        this.errorHandler.handleWithMessage(error, this.transloco.translate('backup.needsSync'), context);
      } else {
        this.errorHandler.handle(error, this.transloco.translate('backup.restoreFailed'));
      }
    } finally {
      this.restoring.set(false);
      input.value = ''; // so the same file can be chosen again
    }
  }

  private summary({ added, barcodesDropped }: RestoreResult): string {
    // A recipe and its ingredient lines are one thing to the user.
    const count = Object.entries(added).reduce((sum, [table, rows]) => table === 'recipe_ingredients' ? sum : sum + rows, 0);
    if (count === 0) return this.transloco.translate('backup.nothingToRestore');
    const restored = this.plural.translate('backup.restored', count);
    return barcodesDropped === 0 ? restored : `${restored} ${this.plural.translate('backup.barcodesDropped', barcodesDropped)}`;
  }
}

import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { BackupService } from '../../core/services/backup.service';
import { ErrorHandlerService } from '../../core/services/error-handler.service';
import { SnackbarService } from '../../core/services/snackbar.service';

/** The Settings card that saves the user's data to a file (F5). */
@Component({
  standalone: true,
  selector: 'pp-backup-settings',
  imports: [MatButtonModule, MatCardModule, MatIconModule, TranslocoModule],
  templateUrl: './backup-settings.component.html',
  styleUrls: ['./backup-settings.component.scss'],
})
export class BackupSettingsComponent {
  private backup = inject(BackupService);
  private snackbar = inject(SnackbarService);
  private errorHandler = inject(ErrorHandlerService);
  private transloco = inject(TranslocoService);

  download(): void {
    try {
      this.backup.download();
      this.snackbar.success(this.transloco.translate('backup.downloaded'));
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('backup.downloadFailed'));
    }
  }
}

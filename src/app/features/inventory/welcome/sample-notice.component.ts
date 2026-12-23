import { Component, DestroyRef, inject, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { SampleDataService } from '../../../core/services/sample-data.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { ConfirmDialog } from '../../../shared/dialogs/confirm/confirm.dialog';

/** Says that the pantry holds sample data, and takes it out (F6). */
@Component({
  standalone: true,
  selector: 'pp-sample-notice',
  imports: [MatButtonModule, TranslocoModule],
  template: `
    <div class="notice" tabindex="-1" data-sample-focus *transloco="let t">
      <span>{{ t('sample.notice') }}</span>
      <button mat-button type="button" (click)="remove()">{{ t('sample.remove') }}</button>
    </div>
  `,
  styles: `
    .notice {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0 var(--spacing-sm);
      margin-bottom: var(--spacing-md);
      padding: var(--spacing-xs) var(--spacing-md);
      border: 1px solid var(--border-color);
      border-radius: var(--border-radius-lg);
    }
  `,
})
export class SampleNoticeComponent {
  private samples = inject(SampleDataService);
  private dialog = inject(MatDialog);
  private snackbar = inject(SnackbarService);
  private errorHandler = inject(ErrorHandlerService);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);

  readonly removed = output<void>();

  remove(): void {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          title: this.transloco.translate('sample.removeTitle'),
          message: this.transloco.translate('sample.removeMessage'),
          confirmLabel: this.transloco.translate('sample.remove'),
          confirmColor: 'warn',
          icon: 'delete',
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => {
        if (!ok) return;
        try {
          this.samples.remove();
          this.snackbar.success(this.transloco.translate('sample.removed'));
          this.removed.emit();
        } catch (error) {
          this.errorHandler.handle(error, this.transloco.translate('sample.removeFailed'));
        }
      });
  }
}

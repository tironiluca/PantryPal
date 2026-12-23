import { Component, computed, inject, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { SampleDataService } from '../../../core/services/sample-data.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { SyncService } from '../../../core/services/sync.service';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';

/** What an account with nothing in it shows instead of an empty inventory (F6). */
@Component({
  standalone: true,
  selector: 'pp-welcome',
  imports: [RouterLink, MatButtonModule, MatIconModule, TranslocoModule, SkeletonComponent],
  templateUrl: './welcome.component.html',
  styleUrls: ['./welcome.component.scss'],
})
export class WelcomeComponent {
  private sync = inject(SyncService);
  private samples = inject(SampleDataService);
  private snackbar = inject(SnackbarService);
  private errorHandler = inject(ErrorHandlerService);
  private transloco = inject(TranslocoService);

  readonly addItem = output<void>();
  readonly scan = output<void>();
  readonly samplesAdded = output<void>();

  /**
   * Until a first sync has finished, an empty device says nothing about the account: its pantry may
   * still be on the way. Sample data waits for it, or it would be mixed into a real pantry.
   */
  readonly accountKnown = computed(() => {
    this.sync.lastSyncTime();
    return this.sync.lastCompleteSync() !== null;
  });
  readonly firstSync = computed(() => this.sync.isSyncing() && !this.accountKnown());

  addSamples(): void {
    try {
      this.samples.add();
      this.snackbar.success(this.transloco.translate('welcome.samplesAdded'));
      this.samplesAdded.emit();
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('welcome.samplesFailed'));
    }
  }
}

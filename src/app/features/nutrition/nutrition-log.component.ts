import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { DataEventsService } from '../../core/services/data-events.service';
import { NutritionEntry, NutritionService } from '../../core/services/nutrition.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { toLocalDateString } from '../../core/utils/expiry';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/dialogs/confirm/confirm.dialog';
import { NumberPipe } from '../../shared/pipes/number.pipe';
import { PluralPipe } from '../../shared/pipes/plural.pipe';

/** What was logged today, so a wrong entry can be taken out. Entries come from the cooking dialog. */
@Component({
  selector: 'pp-nutrition-log',
  standalone: true,
  imports: [MatButtonModule, MatCardModule, MatIconModule, TranslocoModule, NumberPipe, PluralPipe],
  templateUrl: './nutrition-log.component.html',
  styleUrls: ['./nutrition-log.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NutritionLogComponent {
  private nutrition = inject(NutritionService);
  private dialog = inject(MatDialog);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);

  readonly entries = signal<NutritionEntry[]>([]);

  constructor() {
    this.load();
    inject(DataEventsService)
      .on('nutrition_logs', 'recipes')
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.load());
  }

  private load(): void {
    this.entries.set(this.nutrition.entries(toLocalDateString(new Date())));
  }

  name(entry: NutritionEntry): string {
    return entry.recipeName ?? this.transloco.translate('mealPlan.unknownRecipe');
  }

  remove(entry: NutritionEntry): void {
    const data: ConfirmDialogData = {
      title: this.transloco.translate('nutrition.log.removeTitle'),
      message: this.transloco.translate('nutrition.log.removeMessage', { name: this.name(entry) }),
      confirmColor: 'warn',
      icon: 'delete',
    };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(ok => {
        if (!ok) return;
        this.nutrition.deleteLog(entry.id);
        this.snackbar.success(this.transloco.translate('nutrition.log.removed'));
      });
  }
}

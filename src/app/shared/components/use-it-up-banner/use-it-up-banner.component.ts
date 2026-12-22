import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatChipsModule } from '@angular/material/chips';
import { TranslocoModule } from '@jsverse/transloco';
import { DietAdviceService, UseItUpSuggestion } from '../../../core/services/diet-advice.service';
import { DataEventsService } from '../../../core/services/data-events.service';

@Component({
  selector: 'pp-use-it-up-banner',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatChipsModule, RouterLink, TranslocoModule],
  templateUrl: './use-it-up-banner.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './use-it-up-banner.component.scss',
})
export class UseItUpBannerComponent implements OnInit {
  private dietAdvice = inject(DietAdviceService);

  suggestion = signal<UseItUpSuggestion | null>(null);
  dismissed = signal(false);

  constructor() {
    // A sync or an edit can add or clear expiring items. A dismissed banner stays dismissed.
    inject(DataEventsService)
      .on('inventory', 'ingredients', 'recipes', 'recipe_ingredients')
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.load());
  }

  ngOnInit(): void {
    this.load();
  }

  private load(): void {
    try {
      const data = this.dietAdvice.getUseItUpSuggestions(3);
      this.suggestion.set(data.expiringItems.length > 0 ? data : null);
    } catch {
      // Non-critical: silently skip if DB not ready
    }
  }

  dismiss(): void {
    this.dismissed.set(true);
  }
}

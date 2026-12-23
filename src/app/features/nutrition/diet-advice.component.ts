import { Component, inject, signal, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatChipsModule } from '@angular/material/chips';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoModule } from '@jsverse/transloco';
import { DietAdviceService, DietAdvice } from '../../core/services/diet-advice.service';
import { NutritionService } from '../../core/services/nutrition.service';
import { DataEventsService } from '../../core/services/data-events.service';
import { NumberPipe } from '../../shared/pipes/number.pipe';

@Component({
  selector: 'pp-diet-advice',
  standalone: true,
  imports: [NumberPipe, CommonModule, MatCardModule, MatButtonModule, MatIconModule, MatChipsModule, MatProgressBarModule, TranslocoModule],
  templateUrl: './diet-advice.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./diet-advice.component.scss']
})
export class DietAdviceComponent implements OnInit {
  private adviceService = inject(DietAdviceService);
  private nutritionService = inject(NutritionService);

  advice = signal<DietAdvice | null>(null);
  hasGoals = signal(false);

  constructor() {
    // All tabs of the page exist from the start, so this one is there before the first goals are set.
    inject(DataEventsService)
      .on('nutrition_goals', 'nutrition_logs', 'recipes', 'recipe_ingredients', 'ingredients')
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.load());
  }

  ngOnInit(): void {
    this.load();
  }

  private load(): void {
    const goals = this.nutritionService.getGoals();
    this.hasGoals.set(!!goals);
    if (goals) {
      const today = this.formatDate(new Date());
      const summary = this.nutritionService.getDailyNutrition(today);
      this.advice.set(this.adviceService.generateAdvice(summary, goals));
    }
  }

  getFitClass(score: number): string {
    if (score >= 70) return 'fit-high';
    if (score >= 40) return 'fit-mid';
    return 'fit-low';
  }

  private formatDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

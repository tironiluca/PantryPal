import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  ElementRef,
  TemplateRef,
  ViewEncapsulation,
  computed,
  contentChild,
  inject,
  input,
  model,
  output,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { BreakpointObserver } from '@angular/cdk/layout';
import { map } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { TranslocoModule } from '@jsverse/transloco';

/** Marks the filters template of a pp-filter-bar: `<ng-template ppFilters>`. */
@Directive({ selector: 'ng-template[ppFilters]', standalone: true })
export class FilterTemplateDirective {
  readonly template = inject<TemplateRef<unknown>>(TemplateRef);
}

/** From this width the filters sit inline next to the search field. */
export const FILTERS_INLINE_QUERY = '(min-width: 900px)';

/**
 * Shared filter bar (IMPLEMENTATION_PLAN.md, U0/U4): an always-visible search
 * field and, when the screen has more filters, either those filters inline
 * (900 px and up) or a "Filters" button that opens them in a sheet. Pass the
 * filters as an <ng-template>; they are rendered in exactly one place.
 *
 *   <pp-filter-bar [(query)]="searchTerm" [activeCount]="activeFilterCount" (cleared)="clearFilters()">
 *     <ng-template ppFilters> ...mat-form-fields... </ng-template>
 *   </pp-filter-bar>
 *
 * On narrow screens the template renders inside a dialog, outside the host's
 * view. The host's handlers for those fields must call
 * ChangeDetectorRef.markForCheck(), or the host (and its list) is not refreshed
 * when it sits under an OnPush parent such as the app shell.
 */
@Component({
  selector: 'pp-filter-bar',
  standalone: true,
  imports: [
    NgTemplateOutlet,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    TranslocoModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Unencapsulated so the projected filter fields get the shared layout.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'pp-filter-bar' },
  template: `
    <ng-container *transloco="let t">
      <div class="pp-filter-bar__row">
        <mat-form-field appearance="outline" subscriptSizing="dynamic" class="pp-filter-bar__search">
          <mat-label>{{ t('common.search') }}</mat-label>
          <input #searchField matInput [ngModel]="query()" (ngModelChange)="query.set($event)" [placeholder]="placeholder()">
          <mat-icon matPrefix>search</mat-icon>
        </mat-form-field>

        @if (filters(); as filtersTemplate) {
          @if (inline()) {
            <div class="pp-filter-bar__inline">
              <ng-container [ngTemplateOutlet]="filtersTemplate" />
            </div>
          } @else {
            <button mat-stroked-button type="button" class="pp-filter-bar__toggle" (click)="openSheet()">
              <mat-icon>tune</mat-icon>
              {{ t('common.filters') }}
              @if (activeCount() > 0) {
                <span class="pp-filter-bar__count">{{ activeCount() }}</span>
              }
            </button>
          }
        }
      </div>

      <ng-template #sheet>
        <h2 mat-dialog-title>{{ t('common.filters') }}</h2>
        <mat-dialog-content class="pp-filter-bar__sheet">
          <ng-container [ngTemplateOutlet]="filters()!" />
        </mat-dialog-content>
        <mat-dialog-actions align="end">
          @if (activeCount() > 0) {
            <button mat-button type="button" (click)="cleared.emit()">{{ t('inventory.clearFilters') }}</button>
          }
          <button mat-flat-button type="button" mat-dialog-close>{{ t('common.done') }}</button>
        </mat-dialog-actions>
      </ng-template>
    </ng-container>
  `,
  styles: `
    .pp-filter-bar {
      display: block;
      margin-bottom: var(--spacing-md);
    }

    .pp-filter-bar__row {
      display: flex;
      align-items: center;
      gap: var(--spacing-sm);
    }

    .pp-filter-bar__search {
      flex: 1 1 200px;
      min-width: 0;
    }

    .pp-filter-bar__toggle {
      flex-shrink: 0;
      height: 56px;
    }

    .pp-filter-bar__count {
      display: inline-grid;
      place-items: center;
      min-width: 20px;
      height: 20px;
      margin-left: 6px;
      padding: 0 5px;
      border-radius: 10px;
      font-size: 12px;
      font-weight: 700;
      background: var(--pp-accent-fill);
      color: var(--pp-on-accent);
    }

    .pp-filter-bar__inline {
      display: flex;
      align-items: center;
      gap: var(--spacing-sm);
    }

    .pp-filter-bar__inline .mat-mdc-form-field {
      width: 160px;
    }

    .pp-filter-bar__sheet {
      display: flex !important;
      flex-direction: column;
      gap: var(--spacing-sm);
      padding-top: var(--spacing-sm) !important;
    }
  `,
})
export class FilterBarComponent {
  private dialog = inject(MatDialog);

  readonly query = model('');
  readonly placeholder = input('');
  /** Number of filters (other than search) currently applied; shown on the Filters button. */
  readonly activeCount = input(0);
  /** Emitted by "Clear filters" in the sheet. */
  readonly cleared = output<void>();

  private readonly filtersDirective = contentChild(FilterTemplateDirective);
  readonly filters = computed(() => this.filtersDirective()?.template ?? null);
  private readonly sheet = viewChild.required<TemplateRef<unknown>>('sheet');
  private readonly searchField = viewChild.required<ElementRef<HTMLInputElement>>('searchField');

  readonly inline = toSignal(
    inject(BreakpointObserver).observe(FILTERS_INLINE_QUERY).pipe(map(state => state.matches)),
    { initialValue: false },
  );

  openSheet(): void {
    this.dialog.open(this.sheet(), { autoFocus: 'dialog', restoreFocus: true });
  }

  focusSearch(): void {
    this.searchField().nativeElement.focus();
  }
}

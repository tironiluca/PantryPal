import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/**
 * Shared empty state (IMPLEMENTATION_PLAN.md, U0/U2): an icon, a title, an
 * optional message and the actions that get the user unstuck. Project the
 * actions as content, for example:
 *
 *   <pp-empty-state icon="inventory_2" [title]="t('inventory.noItemsYet')" [message]="...">
 *     <button mat-flat-button (click)="add()">...</button>
 *   </pp-empty-state>
 */
@Component({
  selector: 'pp-empty-state',
  standalone: true,
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-icon class="empty-state__icon" aria-hidden="true">{{ icon() }}</mat-icon>
    <h2 class="empty-state__title">{{ title() }}</h2>
    @if (message()) {
      <p class="empty-state__message">{{ message() }}</p>
    }
    <div class="empty-state__actions">
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--spacing-sm);
      padding: var(--spacing-xl) var(--spacing-md);
      text-align: center;
    }

    .empty-state__icon {
      font-size: 64px;
      width: 64px;
      height: 64px;
      color: var(--pp-text-faint);
      margin-bottom: var(--spacing-xs);
    }

    .empty-state__title {
      margin: 0;
      font-size: 18px;
      font-weight: 600;
      color: var(--pp-text-strong);
      text-wrap: balance;
    }

    .empty-state__message {
      margin: 0;
      max-width: 42ch;
      color: var(--pp-text-muted);
      text-wrap: pretty;
    }

    .empty-state__actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--spacing-sm);
      margin-top: var(--spacing-sm);
    }

    .empty-state__actions:empty {
      display: none;
    }
  `,
})
export class EmptyStateComponent {
  readonly icon = input.required<string>();
  readonly title = input.required<string>();
  readonly message = input<string | null | undefined>();
}

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';

export interface FabAction {
  id: string;
  icon: string;
  label: string;
}

/**
 * Shared floating action button (IMPLEMENTATION_PLAN.md, U0/U4).
 *
 * - One action: a single FAB that runs it.
 * - Several actions: one "Add" FAB that opens a menu where every action has a
 *   visible label (the old stacks of unlabelled mini FABs are gone).
 *
 * The host element is an in-flow spacer at the end of the list, so a list
 * scrolled to its end stops above the button instead of under it. The button
 * itself is fixed above the bottom navigation and moves up for a toast.
 * Actions run synchronously in the click, so one may open a file picker.
 */
@Component({
  selector: 'pp-fab-menu',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatMenuModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (actions().length === 1) {
      <button mat-fab type="button" class="pp-fab" [attr.aria-label]="actions()[0].label" [matTooltip]="actions()[0].label"
              (click)="action.emit(actions()[0].id)">
        <mat-icon>{{ actions()[0].icon }}</mat-icon>
      </button>
    } @else {
      <button mat-fab type="button" class="pp-fab" [attr.aria-label]="label()" [matTooltip]="label()" [matMenuTriggerFor]="menu">
        <mat-icon>{{ icon() }}</mat-icon>
      </button>
      <mat-menu #menu="matMenu" yPosition="above" xPosition="before">
        @for (item of actions(); track item.id) {
          <button mat-menu-item type="button" (click)="action.emit(item.id)">
            <mat-icon>{{ item.icon }}</mat-icon>
            <span>{{ item.label }}</span>
          </button>
        }
      </mat-menu>
    }
  `,
  styles: `
    :host {
      display: block;
      /* FAB (56) + its gap above the bar (16) + breathing room. */
      height: 88px;
    }

    .pp-fab {
      position: fixed;
      right: calc(var(--spacing-md) + env(safe-area-inset-right, 0px));
      bottom: calc(var(--pp-bottom-nav-height) + var(--spacing-md) + var(--pp-fab-lift));
      z-index: 15;
      box-shadow: var(--shadow-lg);
      transition: bottom var(--transition-normal);
    }

    @media (min-width: 600px) {
      .pp-fab {
        right: calc(var(--spacing-lg) + env(safe-area-inset-right, 0px));
        bottom: calc(var(--pp-bottom-nav-height) + var(--spacing-lg) + var(--pp-fab-lift));
      }
    }
  `,
})
export class FabMenuComponent {
  /** Actions in menu order; put the most common first. */
  readonly actions = input.required<FabAction[]>();
  /** Accessible name and tooltip of the main button when it opens the menu. */
  readonly label = input('Add');
  readonly icon = input('add');
  readonly action = output<string>();
}

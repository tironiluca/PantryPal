import { ChangeDetectionStrategy, Component, ViewEncapsulation, input } from '@angular/core';

/**
 * Shared page header (IMPLEMENTATION_PLAN.md, U0/U4): the title with its stats
 * on one row, and an optional row of actions that keep their text labels.
 *
 *   <pp-page-header [title]="t('inventory.title')">
 *     <span ppStat>3 items</span>
 *     <button ppAction mat-button>Import</button>
 *   </pp-page-header>
 */
@Component({
  selector: 'pp-page-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Unencapsulated so the projected stats and actions get the shared styles;
  // every selector is scoped under .pp-page-header.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'pp-page-header' },
  template: `
    <div class="pp-page-header__row">
      <h1 class="pp-page-header__title">{{ title() }}</h1>
      <div class="pp-page-header__stats"><ng-content select="[ppStat]" /></div>
    </div>
    <div class="pp-page-header__actions"><ng-content select="[ppAction]" /></div>
  `,
  styles: `
    .pp-page-header {
      display: flex;
      flex-direction: column;
      gap: var(--spacing-sm);
      margin-bottom: var(--spacing-md);
      padding-bottom: var(--spacing-sm);
      border-bottom: 1px solid var(--pp-border);
    }

    .pp-page-header__row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--spacing-sm);
      min-width: 0;
    }

    .pp-page-header__title {
      margin: 0;
      font-size: 22px;
      font-weight: 600;
      line-height: 1.2;
      color: var(--pp-text-strong);
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .pp-page-header__stats {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: var(--spacing-xs);
      flex-shrink: 0;
    }

    .pp-page-header__stats:empty,
    .pp-page-header__actions:empty {
      display: none;
    }

    .pp-page-header [ppStat] {
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 13px;
      font-weight: 600;
      white-space: nowrap;
      background: var(--pp-surface);
      border: 1px solid var(--pp-border);
      color: var(--pp-text-muted);
    }

    .pp-page-header [ppStat].is-warning {
      background: var(--pp-status-soon-bg);
      border-color: transparent;
      color: var(--pp-status-soon);
    }

    .pp-page-header__actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--spacing-xs);
    }

    @media (min-width: 600px) {
      .pp-page-header__title {
        font-size: 24px;
      }
    }
  `,
})
export class PageHeaderComponent {
  readonly title = input.required<string>();
}

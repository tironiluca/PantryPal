import { ChangeDetectionStrategy, Component, DOCUMENT, OnDestroy, OnInit, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoModule } from '@jsverse/transloco';
import { PHONE_MORE_TABS, PHONE_PRIMARY_TABS, WIDE_TABS } from '../../../core/nav-tabs';

/** On <html> while the app shell is shown. Under 600 px that includes its bottom bar; see --pp-bottom-nav-height. */
export const BOTTOM_NAV_CLASS = 'has-bottom-nav';

/**
 * The frame around every signed-in screen: a bottom bar with "More" under
 * 600 px, a navigation rail from 600 px, both built from `NAV_TABS`. The page
 * goes in as content, inside `<main>`.
 */
@Component({
  selector: 'pp-app-shell',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, MatTooltipModule, MatIconModule, MatMenuModule, TranslocoModule],
  templateUrl: './app-shell.component.html',
  styleUrls: ['./app-shell.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppShellComponent implements OnInit, OnDestroy {
  private router = inject(Router);
  private document = inject(DOCUMENT);

  readonly wideTabs = WIDE_TABS;
  readonly phoneTabs = PHONE_PRIMARY_TABS;
  readonly moreTabs = PHONE_MORE_TABS;

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(event => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** True on any screen that lives under "More", so the bar still shows where you are. */
  readonly moreActive = computed(() => {
    const path = this.url().split(/[?#]/)[0];
    return this.moreTabs.some(tab => path === `/home/${tab.route}` || path.startsWith(`/home/${tab.route}/`));
  });

  ngOnInit(): void {
    this.document.documentElement.classList.add(BOTTOM_NAV_CLASS);
  }

  ngOnDestroy(): void {
    this.document.documentElement.classList.remove(BOTTOM_NAV_CLASS);
  }
}

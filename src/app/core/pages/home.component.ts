import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { DOCUMENT } from '@angular/common';
import { filter, map } from 'rxjs';
import { MatTabsModule } from '@angular/material/tabs';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoModule } from '@jsverse/transloco';
import { SyncService } from '../services/sync.service';
import { AuthService } from '../services/auth.service';
import { NAV_TABS, PHONE_MORE_TABS, PHONE_PRIMARY_TABS, WIDE_TABS } from '../nav-tabs';

/** On <html> while the app shell (and its bottom bar) is shown; see --pp-bottom-nav-height. */
export const BOTTOM_NAV_CLASS = 'has-bottom-nav';

@Component({
  selector: 'pp-home',
  standalone: true,
  imports: [
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    MatTabsModule,
    MatTooltipModule,
    MatIconModule,
    MatButtonModule,
    MatMenuModule,
    TranslocoModule,
  ],
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeComponent implements OnInit, OnDestroy {
  private syncService = inject(SyncService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private document = inject(DOCUMENT);

  readonly tabs = NAV_TABS;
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
    if (this.auth.isAuthenticated()) {
      this.syncService.startAutoSync(5);
    }
  }

  ngOnDestroy(): void {
    this.document.documentElement.classList.remove(BOTTOM_NAV_CLASS);
  }
}

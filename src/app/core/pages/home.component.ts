import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SyncService } from '../services/sync.service';
import { AuthService } from '../services/auth.service';
import { AppShellComponent } from '../../shared/components/app-shell/app-shell.component';

/** The signed-in area: the feature routes inside the app shell, with background sync running. */
@Component({
  selector: 'pp-home',
  standalone: true,
  imports: [RouterOutlet, AppShellComponent],
  template: '<pp-app-shell><router-outlet /></pp-app-shell>',
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-height: 0;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeComponent implements OnInit {
  private syncService = inject(SyncService);
  private auth = inject(AuthService);

  ngOnInit(): void {
    if (this.auth.isAuthenticated()) {
      this.syncService.startAutoSync(5);
    }
  }
}

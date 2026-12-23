import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDividerModule } from '@angular/material/divider';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { AuthService } from '../../../core/services/auth.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';

@Component({
  selector: 'pp-login',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatDividerModule,
    MatProgressSpinnerModule,
    TranslocoModule,
  ],
  templateUrl: './login.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./login.component.scss'],
})
export class LoginComponent implements OnInit {
  private auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);

  email = '';
  password = '';
  loading = signal(false);
  hidePassword = signal(true);

  ngOnInit(): void {
    const error = this.auth.takeLinkError();
    if (error) this.snackbar.error(this.transloco.translate(`auth.errors.${error}`));
  }

  async onSubmit(): Promise<void> {
    if (!this.email || !this.password) {
      return;
    }

    this.loading.set(true);

    try {
      const result = await this.auth.signIn(this.email, this.password);

      if (result.success) {
        // Where the user was going when the guard asked them to sign in.
        const target = this.route.snapshot.queryParamMap.get('returnUrl');
        await this.router.navigateByUrl(target?.startsWith('/home') ? target : '/home');
      }
    } finally {
      this.loading.set(false);
    }
  }

  async signInWithGoogle(): Promise<void> {
    await this.auth.signInWithOAuth('google');
  }

  async signInWithGitHub(): Promise<void> {
    await this.auth.signInWithOAuth('github');
  }

  togglePasswordVisibility(): void {
    this.hidePassword.set(!this.hidePassword());
  }
}

import { Component, inject, signal, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDividerModule } from '@angular/material/divider';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDialogModule, MatDialog } from '@angular/material/dialog';
import { AuthService, UserProfile } from '../../../core/services/auth.service';
import { UserProfileService } from '../../../core/services/user-profile.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { BackupService } from '../../../core/services/backup.service';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../../../shared/dialogs/confirm/confirm.dialog';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { DateTimePipe } from '../../../shared/pipes/number.pipe';

@Component({
  selector: 'pp-profile',
  standalone: true,
  imports: [
    DateTimePipe,
    CommonModule,
    FormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatDividerModule,
    MatProgressSpinnerModule,
    MatDialogModule,
    TranslocoModule,
    EmptyStateComponent,
  ],
  templateUrl: './profile.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./profile.component.scss'],
})
export class ProfileComponent implements OnInit {
  private auth = inject(AuthService);
  private profileService = inject(UserProfileService);
  private router = inject(Router);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private dialog = inject(MatDialog);
  private backup = inject(BackupService);
  private errorHandler = inject(ErrorHandlerService);


  profile = signal<UserProfile | null>(null);
  loading = signal(true);
  saving = signal(false);

  // Editable fields
  displayName = '';
  email = '';
  avatarUrl = '';

  async ngOnInit(): Promise<void> {
    await this.loadProfile();
  }

  async loadProfile(): Promise<void> {
    this.loading.set(true);

    try {
      const profile = await this.profileService.getProfile();

      if (profile) {
        this.profile.set(profile);
        this.displayName = profile.displayName || '';
        this.email = profile.email;
        this.avatarUrl = profile.avatarUrl || '';
      }
    } catch (error) {
      // Leave profile() null: the template shows the error state with Retry and Sign out (U2).
      console.error('Failed to load profile', error);
    } finally {
      this.loading.set(false);
    }
  }

  async onSubmit(): Promise<void> {
    this.saving.set(true);

    try {
      const success = await this.profileService.updateProfile({
        displayName: this.displayName,
      });

      if (success) {
        await this.loadProfile();
      }
    } finally {
      this.saving.set(false);
    }
  }

  async onAvatarFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;

    if (!input.files || input.files.length === 0) {
      return;
    }

    const file = input.files[0];
    this.saving.set(true);

    try {
      const avatarUrl = await this.profileService.uploadAvatar(file);

      if (avatarUrl) {
        this.avatarUrl = avatarUrl;
        await this.loadProfile();
      }
    } finally {
      this.saving.set(false);
    }
  }

  async removeAvatar(): Promise<void> {
    const confirmed = await firstValueFrom(
      this.dialog.open(ConfirmDialog, {
        data: {
          title: this.transloco.translate('auth.removeAvatar'),
          message: this.transloco.translate('auth.confirmRemoveAvatar'),
          confirmColor: 'warn',
          icon: 'person_off',
        },
      }).afterClosed()
    );

    if (!confirmed) {
      return;
    }

    this.saving.set(true);

    try {
      const success = await this.profileService.deleteAvatar();

      if (success) {
        this.avatarUrl = '';
        await this.loadProfile();
      }
    } finally {
      this.saving.set(false);
    }
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
  }

  /** Offered next to Delete account, which also clears the data on this device. */
  downloadBackup(): void {
    try {
      this.backup.download();
      this.snackbar.success(this.transloco.translate('backup.downloaded'));
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('backup.downloadFailed'));
    }
  }

  async deleteAccount(): Promise<void> {
    const confirmed = await firstValueFrom(
      this.dialog.open(ConfirmDialog, {
        data: {
          title: this.transloco.translate('auth.deleteAccount'),
          message: this.transloco.translate('auth.confirmDeleteAccount'),
          confirmColor: 'warn',
          icon: 'warning',
          confirmLabel: this.transloco.translate('auth.deleteAccount'),
          requireText: this.transloco.translate('auth.deleteConfirmWord'),
        },
      }).afterClosed()
    );

    if (!confirmed) {
      this.snackbar.info(this.transloco.translate('auth.accountDeletionCancelled'));
      return;
    }

    this.saving.set(true);

    try {
      const success = await this.profileService.deleteAccount();

      if (success) {
        await this.router.navigate(['/auth/login']);
      }
    } finally {
      this.saving.set(false);
    }
  }

  getInitials(): string {
    if (this.displayName) {
      return this.displayName
        .split(' ')
        .map((n) => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2);
    }

    return this.email
      .split('@')[0]
      .slice(0, 2)
      .toUpperCase();
  }
}

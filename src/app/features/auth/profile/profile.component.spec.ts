import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { MatDialog } from '@angular/material/dialog';
import { AuthService } from '../../../core/services/auth.service';
import { UserProfileService } from '../../../core/services/user-profile.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { BackupService } from '../../../core/services/backup.service';
import { of } from 'rxjs';
import { ProfileComponent } from './profile.component';
import { fakeTransloco, translocoTesting } from '../../../../testing/transloco-testing';

function bare(): ProfileComponent & Record<string, any> {
  const component = Object.create(ProfileComponent.prototype) as ProfileComponent & Record<string, any>;
  component.profile = signal(null);
  component.loading = signal(true);
  component.saving = signal(false);
  component.displayName = '';
  component.email = '';
  component.avatarUrl = '';
  component.auth = { signOut: vi.fn().mockResolvedValue(undefined) };
  component.profileService = {
    getProfile: vi.fn().mockResolvedValue({ id: 'u1', email: 'jamie@example.com', displayName: 'Jamie Lee', avatarUrl: 'a.png' }),
    updateProfile: vi.fn().mockResolvedValue(true),
    uploadAvatar: vi.fn().mockResolvedValue('new.png'),
    deleteAvatar: vi.fn().mockResolvedValue(true),
    deleteAccount: vi.fn().mockResolvedValue(true),
  };
  component.router = { navigate: vi.fn().mockResolvedValue(true) };
  component.snackbar = { error: vi.fn(), info: vi.fn(), success: vi.fn() };
  component.backup = { download: vi.fn() };
  component.errorHandler = { handle: vi.fn() };
  component.transloco = fakeTransloco();
  component.dialog = { open: vi.fn(() => ({ afterClosed: () => of(true) })) };
  return component;
}

function fileEvent(files: File[]): Event {
  return { target: { files } } as unknown as Event;
}

describe('ProfileComponent', () => {
  afterEach(() => vi.unstubAllGlobals());

  describe('loadProfile', () => {
    it('populates the editable fields and clears loading', async () => {
      const component = bare();

      await component.ngOnInit();

      expect(component.profile()).toEqual(expect.objectContaining({ email: 'jamie@example.com' }));
      expect(component.displayName).toBe('Jamie Lee');
      expect(component.email).toBe('jamie@example.com');
      expect(component.avatarUrl).toBe('a.png');
      expect(component.loading()).toBe(false);
    });

    it('defaults missing optional fields to empty strings', async () => {
      const component = bare();
      component.profileService.getProfile.mockResolvedValue({ id: 'u1', email: 'x@y.com' });

      await component.loadProfile();

      expect(component.displayName).toBe('');
      expect(component.avatarUrl).toBe('');
    });

    it('leaves fields untouched when there is no profile', async () => {
      const component = bare();
      component.profileService.getProfile.mockResolvedValue(null);

      await component.loadProfile();

      expect(component.profile()).toBeNull();
      expect(component.loading()).toBe(false);
    });

    it('handles a failed lookup instead of throwing, so the page can show its error state', async () => {
      const component = bare();
      component.profileService.getProfile.mockRejectedValue(new Error('offline'));
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await expect(component.loadProfile()).resolves.toBeUndefined();
      expect(component.profile()).toBeNull();
      expect(component.loading()).toBe(false);
    });
  });

  describe('onSubmit', () => {
    it('saves the display name and reloads on success', async () => {
      const component = bare();
      component.displayName = 'New Name';

      await component.onSubmit();

      expect(component.profileService.updateProfile).toHaveBeenCalledWith({ displayName: 'New Name' });
      expect(component.profileService.getProfile).toHaveBeenCalled();
      expect(component.saving()).toBe(false);
    });

    it('does not reload when the update fails', async () => {
      const component = bare();
      component.profileService.updateProfile.mockResolvedValue(false);

      await component.onSubmit();

      expect(component.profileService.getProfile).not.toHaveBeenCalled();
      expect(component.saving()).toBe(false);
    });
  });

  describe('onAvatarFileSelected', () => {
    it('ignores an empty selection', async () => {
      const component = bare();
      await component.onAvatarFileSelected(fileEvent([]));
      expect(component.profileService.uploadAvatar).not.toHaveBeenCalled();
    });

    it('uploads the chosen file and applies the new url', async () => {
      const component = bare();
      component.profileService.getProfile.mockResolvedValue(null);
      const file = new File(['x'], 'me.png');

      await component.onAvatarFileSelected(fileEvent([file]));

      expect(component.profileService.uploadAvatar).toHaveBeenCalledWith(file);
      expect(component.avatarUrl).toBe('new.png');
      expect(component.saving()).toBe(false);
    });

    it('keeps the old avatar when the upload returns nothing', async () => {
      const component = bare();
      component.avatarUrl = 'old.png';
      component.profileService.uploadAvatar.mockResolvedValue(null);

      await component.onAvatarFileSelected(fileEvent([new File(['x'], 'me.png')]));

      expect(component.avatarUrl).toBe('old.png');
    });
  });

  describe('removeAvatar', () => {
    it('does nothing when the confirmation is declined', async () => {
      const component = bare();
      component.dialog.open.mockReturnValue({ afterClosed: () => of(false) });

      await component.removeAvatar();

      expect(component.profileService.deleteAvatar).not.toHaveBeenCalled();
    });

    it('deletes the avatar and clears the url once confirmed', async () => {
      const component = bare();
      component.avatarUrl = 'a.png';
      component.profileService.getProfile.mockResolvedValue(null);

      await component.removeAvatar();

      expect(component.profileService.deleteAvatar).toHaveBeenCalled();
      expect(component.avatarUrl).toBe('');
      expect(component.saving()).toBe(false);
    });
  });

  describe('signOut', () => {
    it('delegates to the auth service', async () => {
      const component = bare();
      await component.signOut();
      expect(component.auth.signOut).toHaveBeenCalled();
    });
  });

  describe('deleteAccount', () => {
    it('asks for typed DELETE confirmation in the app dialog, never the native prompt', async () => {
      const component = bare();
      const promptSpy = vi.fn();
      vi.stubGlobal('prompt', promptSpy);

      await component.deleteAccount();

      expect(component.dialog.open.mock.calls[0][1].data).toMatchObject({ requireText: 'DELETE', confirmColor: 'warn' });
      expect(promptSpy).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it('does nothing but report cancellation when the dialog is dismissed', async () => {
      const component = bare();
      component.dialog.open.mockReturnValue({ afterClosed: () => of(false) });

      await component.deleteAccount();

      expect(component.profileService.deleteAccount).not.toHaveBeenCalled();
      expect(component.snackbar.info).toHaveBeenCalledWith('Account deletion cancelled');
    });

    it('deletes the account and returns to login after confirmation', async () => {
      const component = bare();

      await component.deleteAccount();

      expect(component.profileService.deleteAccount).toHaveBeenCalled();
      expect(component.router.navigate).toHaveBeenCalledWith(['/auth/login']);
      expect(component.saving()).toBe(false);
    });

    it('stays on the page when deletion fails', async () => {
      const component = bare();
      component.profileService.deleteAccount.mockResolvedValue(false);

      await component.deleteAccount();

      expect(component.router.navigate).not.toHaveBeenCalled();
    });
  });

  describe('downloadBackup', () => {
    it('saves the file and says so', () => {
      const component = bare();
      component.downloadBackup();
      expect(component.backup.download).toHaveBeenCalledTimes(1);
      expect(component.snackbar.success).toHaveBeenCalledWith('Backup downloaded');
    });

    it('reports a backup that could not be made', () => {
      const component = bare();
      component.backup.download.mockImplementation(() => { throw new Error('no database'); });
      component.downloadBackup();
      expect(component.errorHandler.handle).toHaveBeenCalledWith(expect.any(Error), "Couldn't create the backup");
      expect(component.snackbar.success).not.toHaveBeenCalled();
    });
  });

  describe('getInitials', () => {
    it('uses the first letters of up to two name parts', () => {
      const component = bare();
      component.displayName = 'jamie lee smith';
      expect(component.getInitials()).toBe('JL');
    });

    it('falls back to the first two letters of the email handle', () => {
      const component = bare();
      component.email = 'robin@example.com';
      expect(component.getInitials()).toBe('RO');
    });
  });

  describe('page when the profile cannot be loaded (U2)', () => {
    async function render(getProfile: ReturnType<typeof vi.fn>) {
      const signOut = vi.fn().mockResolvedValue(undefined);
      await TestBed.configureTestingModule({
        imports: [
          ProfileComponent,
          MatIconTestingModule,
          translocoTesting(),
        ],
        providers: [
          provideRouter([]),
          { provide: AuthService, useValue: { signOut } },
          { provide: UserProfileService, useValue: { getProfile } },
          { provide: SnackbarService, useValue: { error: vi.fn(), info: vi.fn(), success: vi.fn() } },
          { provide: MatDialog, useValue: { open: vi.fn() } },
          { provide: BackupService, useValue: { download: vi.fn() } },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(ProfileComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return { el: fixture.nativeElement as HTMLElement, signOut, fixture };
    }

    const buttons = (el: HTMLElement) => [...el.querySelectorAll('pp-empty-state button')] as HTMLButtonElement[];

    it('shows an error state with Try again and Sign out instead of a blank page', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { el } = await render(vi.fn().mockRejectedValue(new Error('offline')));

      expect(el.querySelector('pp-empty-state h2')?.textContent).toContain("We couldn't load your profile");
      expect(buttons(el).map(b => b.textContent!.trim())).toEqual([
        expect.stringContaining('Try again'),
        expect.stringContaining('Sign Out'),
      ]);
    });

    it('shows the same state when the profile row is missing, and Try again reloads it', async () => {
      const getProfile = vi.fn().mockResolvedValue(null);
      const { el, fixture } = await render(getProfile);
      expect(el.querySelector('pp-empty-state')).not.toBeNull();

      getProfile.mockResolvedValue({ id: 'u1', email: 'jamie@example.com', displayName: 'Jamie' });
      buttons(el)[0].click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(getProfile).toHaveBeenCalledTimes(2);
      expect(el.querySelector('pp-empty-state')).toBeNull();
      expect(el.querySelector('.profile-card')).not.toBeNull();
    });

    it('lets the user sign out from the error state', async () => {
      const { el, signOut } = await render(vi.fn().mockResolvedValue(null));
      buttons(el)[1].click();
      expect(signOut).toHaveBeenCalled();
    });
  });
});

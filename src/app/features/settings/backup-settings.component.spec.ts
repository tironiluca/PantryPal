import { TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { BackupSettingsComponent } from './backup-settings.component';
import { BackupService, RestoreNeedsSyncError } from '../../core/services/backup.service';
import { ErrorHandlerService } from '../../core/services/error-handler.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { BackupError, BackupProblem } from '../../core/utils/backup-format';
import { translocoTesting } from '../../../testing/transloco-testing';

describe('BackupSettingsComponent', () => {
  function render() {
    const backup = { download: vi.fn(), restore: vi.fn() };
    const snackbar = { success: vi.fn() };
    const errors = { handle: vi.fn(), handleWithMessage: vi.fn() };
    TestBed.configureTestingModule({
      imports: [BackupSettingsComponent, MatIconTestingModule, translocoTesting()],
      providers: [
        { provide: BackupService, useValue: backup },
        { provide: SnackbarService, useValue: snackbar },
        { provide: ErrorHandlerService, useValue: errors },
      ],
    });
    const fixture = TestBed.createComponent(BackupSettingsComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const button = (text: string) => [...el.querySelectorAll('button')].find(b => b.textContent?.includes(text))!;
    const pick = (files: File[]) => {
      const target = { files, value: 'C:\\fakepath\\backup.json' };
      return { target, done: fixture.componentInstance.onFile({ target } as unknown as Event) };
    };
    return { fixture, el, button, pick, backup, snackbar, errors };
  }
  const file = new File(['{}'], 'backup.json');

  it('downloads a backup and says so, or reports why it could not', () => {
    const { button, backup, snackbar, errors } = render();
    button('Download backup').click();
    expect(snackbar.success).toHaveBeenCalledWith('Backup downloaded');

    backup.download.mockImplementation(() => { throw new Error('no database'); });
    button('Download backup').click();
    expect(errors.handle).toHaveBeenCalledWith(expect.any(Error), "Couldn't create the backup");
    expect(snackbar.success).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ added: { recipes: 1, recipe_ingredients: 8 }, barcodesDropped: 0 }, '1 item restored.'],
    [{ added: { recipes: 1, inventory: 3 }, barcodesDropped: 2 }, '4 items restored. 2 came back without their barcodes, because other items use them.'],
    [{ added: {}, barcodesDropped: 0 }, 'Everything in this backup is already here.'],
  ])('sums up a restore: %o', async (result, message) => {
    const { pick, backup, snackbar } = render();
    backup.restore.mockResolvedValue(result);
    await pick([file]).done;
    expect(backup.restore).toHaveBeenCalledWith(file);
    expect(snackbar.success).toHaveBeenCalledWith(message);
  });

  it('blocks a second restore while one runs, then lets the same file be chosen again', async () => {
    const { fixture, button, pick, backup } = render();
    let finish!: (result: object) => void;
    backup.restore.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const { target, done } = pick([file]);
    fixture.detectChanges();
    expect(button('Restoring').disabled).toBe(true);

    finish({ added: {}, barcodesDropped: 0 });
    await done;
    fixture.detectChanges();
    expect(button('Restore a backup').disabled).toBe(false);
    expect(target.value).toBe('');
  });

  it.each<[BackupProblem, string]>([
    ['tooLarge', 'too large'], ['notABackup', "isn't a PantryPal backup"], ['newerVersion', 'newer version'], ['damaged', 'damaged'],
  ])('explains a file refused as %s', async (problem, text) => {
    const { pick, backup, errors, snackbar } = render();
    backup.restore.mockRejectedValue(new BackupError(problem, 'detail'));
    await pick([file]).done;
    expect(errors.handleWithMessage).toHaveBeenCalledWith(expect.any(BackupError), expect.stringContaining(text), 'Restore');
    expect(snackbar.success).not.toHaveBeenCalled();
  });

  it('asks for a connection when the cloud cannot be read, and reports anything else', async () => {
    const { pick, backup, errors } = render();
    backup.restore.mockRejectedValue(new RestoreNeedsSyncError('Offline'));
    await pick([file]).done;
    expect(errors.handleWithMessage).toHaveBeenCalledWith(expect.any(Error), expect.stringContaining('Check your connection'), 'Restore');

    backup.restore.mockRejectedValue(new Error('disk full'));
    await pick([file]).done;
    expect(errors.handle).toHaveBeenCalledWith(expect.any(Error), "Couldn't restore the backup");
  });

  it('does nothing when the file picker is cancelled', async () => {
    const { pick, backup } = render();
    await pick([]).done;
    expect(backup.restore).not.toHaveBeenCalled();
  });
});

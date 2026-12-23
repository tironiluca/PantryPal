import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subject } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import { SnackbarService } from './snackbar.service';
import { translocoTesting } from '../../../testing/transloco-testing';

describe('SnackbarService', () => {
  let service: SnackbarService;
  let snackbar: { open: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    snackbar = { open: vi.fn() };
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [SnackbarService, { provide: MatSnackBar, useValue: snackbar }],
    });
    service = TestBed.inject(SnackbarService);
  });

  it.each([
    ['success', 'Saved', 3000, 'success-snackbar'],
    ['error', 'Failed', 5000, 'error-snackbar'],
    ['info', 'Loading', 3000, undefined],
    ['warning', 'Warning', 4000, 'warning-snackbar'],
  ])(
    'opens the %s notification with the expected options',
    (type, message, duration, panelClass) => {
      service[type as 'success' | 'error' | 'info' | 'warning'](message);

      expect(snackbar.open).toHaveBeenCalledWith(
        message,
        'Close',
        expect.objectContaining({
          duration,
          ...(panelClass ? { panelClass } : {}),
          horizontalPosition: 'center',
          verticalPosition: 'bottom',
        })
      );
    }
  );

  it('runs an action offered in place of Close, and leaves more time for it', () => {
    const pressed = new Subject<void>();
    snackbar.open.mockReturnValue({ onAction: () => pressed, afterDismissed: () => new Subject() });
    const run = vi.fn();

    service.error('Sync incomplete', { label: 'Details', run });

    expect(snackbar.open).toHaveBeenCalledWith('Sync incomplete', 'Details', expect.objectContaining({ duration: 10000 }));
    expect(run).not.toHaveBeenCalled();
    pressed.next();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('labels the close action in the active language (U7)', () => {
    TestBed.inject(TranslocoService).setActiveLang('it');

    service.info('Salvato');

    expect(snackbar.open).toHaveBeenCalledWith('Salvato', 'Chiudi', expect.any(Object));
  });

  it('says "Close" before the translations have loaded', () => {
    vi.spyOn(TestBed.inject(TranslocoService), 'translate').mockReturnValue('common.close');

    service.error('Startup failed');

    expect(snackbar.open).toHaveBeenCalledWith('Startup failed', 'Close', expect.any(Object));
  });

  describe('toast-open flag (U3)', () => {
    const root = document.documentElement;
    const fakeRef = () => {
      const dismissed = new Subject<void>();
      return { ref: { afterDismissed: () => dismissed.asObservable() }, dismiss: () => dismissed.next() };
    };

    beforeEach(() => root.classList.remove('has-toast'));

    it('marks the document while a toast is on screen', () => {
      const toast = fakeRef();
      snackbar.open.mockReturnValue(toast.ref);

      service.success('Saved');
      expect(root.classList.contains('has-toast')).toBe(true);

      toast.dismiss();
      expect(root.classList.contains('has-toast')).toBe(false);
    });

    it('keeps the flag when an older, replaced toast closes', () => {
      const first = fakeRef();
      const second = fakeRef();
      snackbar.open.mockReturnValueOnce(first.ref).mockReturnValueOnce(second.ref);

      service.info('One');
      service.error('Two');
      first.dismiss();
      expect(root.classList.contains('has-toast')).toBe(true);

      second.dismiss();
      expect(root.classList.contains('has-toast')).toBe(false);
    });
  });
});

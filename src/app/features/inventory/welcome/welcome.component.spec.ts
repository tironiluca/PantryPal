import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { SampleDataService } from '../../../core/services/sample-data.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { SyncService } from '../../../core/services/sync.service';
import { translocoTesting } from '../../../../testing/transloco-testing';
import { SampleNoticeComponent } from './sample-notice.component';
import { WelcomeComponent } from './welcome.component';

describe('first-run guide (F6)', () => {
  let lastComplete: string | null;
  const isSyncing = signal(false);
  const lastSyncTime = signal<Date | null>(null);
  const samples = { add: vi.fn(), remove: vi.fn() };
  const snackbar = { success: vi.fn() };
  const errorHandler = { handle: vi.fn() };
  const dialog = { open: vi.fn() };

  beforeEach(() => {
    vi.resetAllMocks();
    lastComplete = '2026-01-01T00:00:00.000Z';
    isSyncing.set(false);
    lastSyncTime.set(null);
    TestBed.configureTestingModule({
      imports: [WelcomeComponent, SampleNoticeComponent, MatIconTestingModule, translocoTesting()],
      providers: [
        provideRouter([]),
        {
          provide: SyncService,
          useValue: { isSyncing, lastSyncTime, lastCompleteSync: () => lastComplete },
        },
        { provide: SampleDataService, useValue: samples },
        { provide: SnackbarService, useValue: snackbar },
        { provide: ErrorHandlerService, useValue: errorHandler },
        { provide: MatDialog, useValue: dialog },
      ],
    });
  });

  function button(el: HTMLElement, text: string) {
    return [...el.querySelectorAll('button')].find(b => b.textContent?.includes(text));
  }

  describe('WelcomeComponent', () => {
    function render() {
      const fixture = TestBed.createComponent(WelcomeComponent);
      fixture.detectChanges();
      return { fixture, el: fixture.nativeElement as HTMLElement };
    }

    it('offers the first steps', () => {
      const { fixture, el } = render();
      const pressed: string[] = [];
      fixture.componentInstance.addItem.subscribe(() => pressed.push('add'));
      fixture.componentInstance.scan.subscribe(() => pressed.push('scan'));

      button(el, 'Add Inventory Item')!.click();
      button(el, 'Scan a barcode')!.click();

      expect(pressed).toEqual(['add', 'scan']);
      expect([...el.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual([
        '/home/recipes',
        '/home/meal-plan',
      ]);
    });

    it('waits for the first sync before it calls the account empty', () => {
      lastComplete = null;
      isSyncing.set(true);
      const { fixture, el } = render();
      expect(el.textContent).toContain('Getting your pantry from your account');
      expect(el.textContent).not.toContain('Welcome');

      lastComplete = '2026-01-01T00:00:00.000Z';
      lastSyncTime.set(new Date());
      isSyncing.set(false);
      fixture.detectChanges();
      expect(el.textContent).toContain('Welcome to PantryPal');
      expect(button(el, 'Add sample data')).toBeDefined();
    });

    it('does not offer samples while the account may hold a real pantry', () => {
      lastComplete = null; // offline, or the first sync failed
      const { el } = render();
      expect(el.textContent).toContain('Welcome to PantryPal');
      expect(button(el, 'Add sample data')).toBeUndefined();
    });

    it('adds the samples, and says when it could not', () => {
      const { el } = render();
      button(el, 'Add sample data')!.click();
      expect(snackbar.success).toHaveBeenCalledWith('Sample data added');

      samples.add.mockImplementation(() => {
        throw new Error('full');
      });
      button(el, 'Add sample data')!.click();
      expect(errorHandler.handle).toHaveBeenCalledWith(
        expect.any(Error),
        "Couldn't add the sample data"
      );
    });
  });

  describe('SampleNoticeComponent', () => {
    function press(confirmed: boolean) {
      dialog.open.mockReturnValue({ afterClosed: () => of(confirmed) });
      const fixture = TestBed.createComponent(SampleNoticeComponent);
      fixture.detectChanges();
      button(fixture.nativeElement, 'Remove sample data')!.click();
    }

    it('removes the samples only after a confirmation', () => {
      press(false);
      expect(samples.remove).not.toHaveBeenCalled();
      press(true);
      expect(samples.remove).toHaveBeenCalledTimes(1);
      expect(snackbar.success).toHaveBeenCalledWith('Sample data removed');
    });

    it('says when it could not remove them', () => {
      samples.remove.mockImplementation(() => {
        throw new Error('locked');
      });
      press(true);
      expect(errorHandler.handle).toHaveBeenCalledWith(
        expect.any(Error),
        "Couldn't remove the sample data"
      );
    });
  });
});

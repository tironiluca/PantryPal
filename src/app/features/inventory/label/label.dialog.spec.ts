import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { ExportService } from '../../../core/services/export.service';
import { translocoTesting } from '../../../../testing/transloco-testing';
import { LabelDialog } from './label.dialog';

describe('LabelDialog', () => {
  const label = { name: 'Ragù', code: 'PP-7K3M9Q2X', details: ['3 pcs', 'Use by 12/31/2026'] };
  const printLabel = vi.fn();

  function render(unsaved: boolean) {
    TestBed.configureTestingModule({
      imports: [LabelDialog, MatIconTestingModule, translocoTesting()],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { label, unsaved } },
        { provide: ExportService, useValue: { printLabel } },
      ],
    });
    const fixture = TestBed.createComponent(LabelDialog);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the label and prints it', () => {
    const el = render(false);
    for (const text of ['Ragù', '3 pcs', 'Use by 12/31/2026', 'PP-7K3M9Q2X']) {
      expect(el.querySelector('.label')?.textContent).toContain(text);
    }
    expect(el.querySelector('svg')?.getAttribute('aria-label')).toBe('QR code');
    expect(el.querySelector('path')?.getAttribute('d')).toMatch(/^M\d/);
    expect(el.textContent).not.toContain('Save the item too');

    [...el.querySelectorAll('button')].find(b => b.textContent?.includes('Print label'))!.click();
    expect(printLabel).toHaveBeenCalledWith(label);
  });

  it('says that a new code needs the item to be saved', () => {
    expect(render(true).textContent).toContain('Save the item too');
  });
});

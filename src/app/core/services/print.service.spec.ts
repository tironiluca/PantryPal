import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/transloco-testing';
import { PrintService } from './print.service';

describe('PrintService', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [translocoTesting()] }));

  it('prints the QR code, the name and the details, with the text escaped', () => {
    vi.useFakeTimers();
    const printWindow = {
      document: { write: vi.fn(), close: vi.fn() },
      focus: vi.fn(),
      print: vi.fn(),
    };
    const open = vi.spyOn(window, 'open').mockReturnValue(printWindow as any);

    TestBed.inject(PrintService).printLabel({
      name: 'Ragù <b>',
      code: 'PP-7K3M9Q2X',
      details: ['3 pcs', 'Use by 1/2/2027'],
    });
    vi.advanceTimersByTime(250);

    const page = new DOMParser().parseFromString(
      printWindow.document.write.mock.calls[0][0],
      'text/html'
    );
    expect(page.title).toBe('Ragù <b>');
    expect(page.querySelector('strong')?.textContent).toBe('Ragù <b>');
    expect([...page.querySelectorAll('span')].map(s => s.textContent)).toEqual([
      '3 pcs',
      'Use by 1/2/2027',
    ]);
    expect(page.querySelector('code')?.textContent).toBe('PP-7K3M9Q2X');
    expect(page.querySelector('path')?.getAttribute('d')).toMatch(/^M\d/);
    expect(printWindow.print).toHaveBeenCalledOnce();

    vi.useRealTimers();
    open.mockRestore();
  });
});

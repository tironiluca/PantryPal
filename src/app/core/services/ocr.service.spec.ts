import { TestBed } from '@angular/core/testing';
import Tesseract from 'tesseract.js';
import { LocaleDateAdapter } from './locale-date-adapter';
import { OcrService } from './ocr.service';

vi.mock('tesseract.js', () => ({
  default: { recognize: vi.fn() },
}));

function recognizeText(text: string) {
  (Tesseract.recognize as any).mockResolvedValue({ data: { text } });
}

describe('OcrService', () => {
  let service: OcrService;
  let order: ('day' | 'month' | 'year')[];

  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 5, 1, 15, 30));
    order = ['month', 'day', 'year'];
    TestBed.configureTestingModule({
      providers: [{ provide: LocaleDateAdapter, useValue: { dateOrder: () => order } }],
    });
    service = TestBed.inject(OcrService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('returns raw bilingual OCR text for receipt review', async () => {
    const file = {} as File;
    const text = 'LATTE 1,20\nTOTALE 1,20';
    recognizeText(text);
    await expect(service.extractReceiptText(file)).resolves.toBe(text);
    expect(Tesseract.recognize).toHaveBeenCalledWith(file, 'eng+ita');
  });

  it('returns null when no date-like text is found', async () => {
    recognizeText('best before: soon, no digits here');
    await expect(service.extractExpiry({} as File)).resolves.toBeNull();
  });

  it('extracts an ISO yyyy-mm-dd date found in the scanned text', async () => {
    recognizeText('Best before\n2027-08-15\nEnjoy fresh');
    await expect(service.extractExpiry({} as File)).resolves.toBe('2027-08-15');
  });

  it('extracts a month/day/year date and reassembles it as ISO', async () => {
    recognizeText('EXP 08/15/2027');
    await expect(service.extractExpiry({} as File)).resolves.toBe('2027-08-15');
  });

  it('normalizes dot and dash separated dates before parsing', async () => {
    recognizeText('EXP 08.15.2027');
    await expect(service.extractExpiry({} as File)).resolves.toBe('2027-08-15');
  });

  it('returns null for a date already in the past', async () => {
    recognizeText('EXP 01/01/2020');
    await expect(service.extractExpiry({} as File)).resolves.toBeNull();
  });

  it('returns null for a date more than five years in the future', async () => {
    recognizeText('EXP 01/01/2035');
    await expect(service.extractExpiry({} as File)).resolves.toBeNull();
  });

  describe('day and month order', () => {
    const cases: [string, 'day' | 'month', string, string][] = [
      // [label, first part in the app locale, expected, why]
      ['31/12/2026', 'month', '2026-12-31', 'a first number over 12 is a day, whatever the app locale'],
      ['31.12.2026', 'month', '2026-12-31', 'the same with dots'],
      ['12/31/2026', 'day', '2026-12-31', 'a second number over 12 is a day, whatever the app locale'],
      ['05/12/2026', 'day', '2026-12-05', 'an ambiguous date follows a day-first locale'],
      ['07/12/2026', 'month', '2026-07-12', 'an ambiguous date follows a month-first locale'],
    ];

    it.each(cases)('reads %s with a %s-first locale as %s', async (label, first, expected) => {
      order = first === 'day' ? ['day', 'month', 'year'] : ['month', 'day', 'year'];
      recognizeText(`EXP ${label}`);
      await expect(service.extractExpiry({} as File)).resolves.toBe(expected);
    });

    it.each(['31/02/2027', '32/12/2026', '13/13/2026', '00/12/2026'])('rejects %s, which is not a date', async label => {
      order = ['day', 'month', 'year'];
      recognizeText(`EXP ${label}`);
      await expect(service.extractExpiry({} as File)).resolves.toBeNull();
    });
  });

  it('accepts a label that expires today, and rejects yesterday', async () => {
    recognizeText('EXP 2026-06-01');
    await expect(service.extractExpiry({} as File)).resolves.toBe('2026-06-01');
    recognizeText('EXP 2026-05-31');
    await expect(service.extractExpiry({} as File)).resolves.toBeNull();
  });

  it('returns null when the matched text does not form a valid calendar date', async () => {
    recognizeText('CODE 9999-99-99');
    await expect(service.extractExpiry({} as File)).resolves.toBeNull();
  });
});

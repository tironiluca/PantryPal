import { TestBed } from '@angular/core/testing';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import { OcrService } from './ocr.service';
import { pdfTextLines, ReceiptPdfLimitError, ReceiptPdfService } from './receipt-pdf.service';

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: vi.fn(),
  Util: { transform: (_viewport: number[], matrix: number[]) => matrix },
}));

describe('ReceiptPdfService', () => {
  let service: ReceiptPdfService;
  let ocr: ReturnType<typeof vi.fn>;
  const file = { arrayBuffer: async () => new ArrayBuffer(16) } as File;
  const page = (items: unknown[]) => ({
    getViewport: () => ({ width: 300, height: 600, transform: [1, 0, 0, 1, 0, 0] }),
    getTextContent: async () => ({ items }),
    render: vi.fn(() => ({ promise: Promise.resolve() })),
    cleanup: vi.fn(),
  });

  beforeEach(() => {
    ocr = vi.fn().mockResolvedValue('LATTE 1,20');
    TestBed.configureTestingModule({
      providers: [{ provide: OcrService, useValue: { extractReceiptText: ocr } }],
    });
    service = TestBed.inject(ReceiptPdfService);
  });
  afterEach(() => vi.restoreAllMocks());

  function mockPdf(pages: ReturnType<typeof page>[], count = pages.length) {
    const destroy = vi.fn();
    vi.mocked(getDocument).mockReturnValue({
      promise: Promise.resolve({
        numPages: count,
        getPage: async (index: number) => pages[index - 1],
      }),
      destroy,
    } as never);
    return destroy;
  }

  it('joins spatially positioned names and prices into receipt lines', () => {
    expect(
      pdfTextLines([
        { text: '1,20', x: 200, y: 10 },
        { text: 'LATTE', x: 10, y: 11 },
        { text: '2,50', x: 200, y: 22 },
        { text: 'PANE', x: 10, y: 22 },
      ])
    ).toBe('LATTE 1,20\nPANE 2,50');
  });

  it('extracts text in page order, never invoking OCR for selectable text', async () => {
    const a = page([
      { str: 'LATTE', transform: [1, 0, 0, 1, 10, 10] },
      { str: '1,20', transform: [1, 0, 0, 1, 200, 10] },
    ]);
    const b = page([{ str: 'PANE 2,00', transform: [1, 0, 0, 1, 10, 10] }]);
    const destroy = mockPdf([a, b]);
    expect(await service.extractText(file)).toBe('LATTE 1,20\nPANE 2,00');
    expect(ocr).not.toHaveBeenCalled();
    expect(GlobalWorkerOptions.workerSrc).toContain('/assets/pdfjs/pdf.worker.min.mjs');
    expect(a.cleanup).toHaveBeenCalled();
    expect(destroy).toHaveBeenCalled();
  });

  it('renders image-only pages and uses local OCR', async () => {
    const scanned = page([]);
    const destroy = mockPdf([scanned]);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback =>
      callback(new Blob(['image'], { type: 'image/png' }))
    );
    expect(await service.extractText(file)).toBe('LATTE 1,20');
    expect(scanned.render).toHaveBeenCalled();
    expect(ocr).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/png' }));
    expect(destroy).toHaveBeenCalled();
  });

  it('rejects overlong PDFs and releases the worker', async () => {
    const destroy = mockPdf([], 13);
    await expect(service.extractText(file)).rejects.toBeInstanceOf(ReceiptPdfLimitError);
    expect(destroy).toHaveBeenCalled();
  });
});

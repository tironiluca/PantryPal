import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { translocoTesting } from '../../../testing/transloco-testing';
import { DbService } from '../../core/services/db.service';
import { OcrService } from '../../core/services/ocr.service';
import {
  DuplicateReceiptError,
  ReceiptImportService,
} from '../../core/services/receipt-import.service';
import { ReceiptPdfService } from '../../core/services/receipt-pdf.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { ReceiptImportDialog } from './receipt-import.dialog';

vi.mock('../../core/utils/receipt-fingerprint', async importOriginal => {
  const actual = await importOriginal<typeof import('../../core/utils/receipt-fingerprint')>();
  return {
    ...actual,
    fileFingerprint: vi.fn(async () => 'a'.repeat(64)),
    textFingerprint: vi.fn(async () => 'b'.repeat(64)),
  };
});

describe('ReceiptImportDialog', () => {
  let fixture: ComponentFixture<ReceiptImportDialog>;
  let component: ReceiptImportDialog;
  let importItems: ReturnType<typeof vi.fn>;
  let extractReceiptText: ReturnType<typeof vi.fn>;
  let close: ReturnType<typeof vi.fn>;
  let isDuplicate: ReturnType<typeof vi.fn>;
  let extractPdfText: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    importItems = vi.fn().mockReturnValue(1);
    extractReceiptText = vi.fn().mockResolvedValue('2 x Milk 4.20');
    close = vi.fn();
    isDuplicate = vi.fn().mockReturnValue(false);
    extractPdfText = vi.fn().mockResolvedValue('2 x Milk 4.20');

    await TestBed.configureTestingModule({
      imports: [
        ReceiptImportDialog,
        NoopAnimationsModule,
        MatIconTestingModule,
        translocoTesting(),
      ],
      providers: [
        { provide: DbService, useValue: { getCurrentUserId: () => 'me' } },
        { provide: OcrService, useValue: { extractReceiptText } },
        {
          provide: ReceiptImportService,
          useValue: { ownIngredients: () => [{ name: 'Milk' }], importItems, isDuplicate },
        },
        { provide: ReceiptPdfService, useValue: { extractText: extractPdfText } },
        { provide: SnackbarService, useValue: { success: vi.fn() } },
        { provide: MatDialogRef, useValue: { close } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ReceiptImportDialog);
    component = fixture.componentInstance;
  });

  function fileEvent(file: File): Event {
    return { target: { files: [file], value: 'selected' } } as unknown as Event;
  }

  it('uses OCR for an image and writes nothing until reviewed items are confirmed', async () => {
    const file = new File(['image'], 'receipt.png', { type: 'image/png' });
    await component.onFile(fileEvent(file));

    expect(extractReceiptText).toHaveBeenCalledWith(file);
    expect(component.rows).toMatchObject([{ name: 'Milk', quantity: 2, unit: 'pcs' }]);
    expect(importItems).not.toHaveBeenCalled();

    component.rows[0].quantity = 3;
    fixture.detectChanges();
    expect(component.canSave()).toBe(true);
    await component.save();

    expect(importItems).toHaveBeenCalledWith(
      [expect.objectContaining({ name: 'Milk', quantity: 3, unit: 'pcs' })],
      'me',
      { file: 'a'.repeat(64), text: 'b'.repeat(64) }
    );
    expect(close).toHaveBeenCalledWith(true);
  });

  it('parses pasted text, allows removing unwanted lines and adding missing products', () => {
    component.onTextChange('Milk 1.00\nSoap 2.00\nTOTAL 3.00');
    component.parse();
    component.removeRow(component.rows[1]);
    component.addRow();
    expect(component.canSave()).toBe(false);

    component.rows[1].name = 'Eggs';
    expect(component.canSave()).toBe(true);
    expect(component.suggestions('mil')).toEqual(['Milk']);
    expect(importItems).not.toHaveBeenCalled();
  });

  it('reads a text receipt without OCR', async () => {
    const file = new File(['Milk 1.00'], 'receipt.txt', { type: 'text/plain' });
    Object.defineProperty(file, 'text', { value: async () => 'Milk 1.00' });
    await component.onFile(fileEvent(file));
    expect(extractReceiptText).not.toHaveBeenCalled();
    expect(component.rows).toMatchObject([{ name: 'Milk' }]);
  });

  it('rejects unsupported files and lets the user recover from OCR failure', async () => {
    await component.onFile(
      fileEvent(new File(['archive'], 'receipt.zip', { type: 'application/zip' }))
    );
    expect(component.error()).toBe('receiptImport.unsupportedFile');
    extractReceiptText.mockRejectedValueOnce(new Error('OCR failed'));
    await component.onFile(fileEvent(new File(['image'], 'receipt.png', { type: 'image/png' })));
    expect(component.error()).toBe('receiptImport.readFailed');
    expect(component.reading()).toBe(false);

    component.onTextChange('Milk 1.20');
    component.parse();
    expect(component.canSave()).toBe(true);
  });

  it('keeps the review open when saving fails', async () => {
    component.onTextChange('Milk 1.20');
    component.parse();
    importItems.mockImplementationOnce(() => {
      throw new Error('write failed');
    });
    await component.save();
    expect(close).not.toHaveBeenCalled();
    expect(component.error()).toBe('receiptImport.saveFailed');
    expect(component.canSave()).toBe(true);
  });
  it('extracts digital PDF text without using image OCR', async () => {
    const file = new File(['pdf'], 'receipt.pdf', { type: 'application/pdf' });
    await component.onFile(fileEvent(file));
    expect(extractPdfText).toHaveBeenCalledWith(file, expect.any(AbortSignal));
    expect(extractReceiptText).not.toHaveBeenCalled();
    expect(component.rows).toMatchObject([{ name: 'Milk', quantity: 2 }]);
  });

  it('stops a renamed duplicate before extracting it', async () => {
    isDuplicate.mockReturnValueOnce(true);
    await component.onFile(
      fileEvent(new File(['pdf'], 'renamed.pdf', { type: 'application/pdf' }))
    );
    expect(extractPdfText).not.toHaveBeenCalled();
    expect(component.error()).toBe('receiptImport.duplicate');
    expect(component.canSave()).toBe(false);
    component.clearReceipt();
    expect(component.duplicate()).toBe(false);
  });

  it('blocks duplicate pasted receipts at confirmation', async () => {
    component.onTextChange('Milk 1.20');
    component.parse();
    importItems.mockImplementationOnce(() => {
      throw new DuplicateReceiptError();
    });
    await component.save();
    expect(close).not.toHaveBeenCalled();
    expect(component.error()).toBe('receiptImport.duplicate');
    expect(component.canSave()).toBe(false);
  });
});

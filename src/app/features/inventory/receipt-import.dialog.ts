import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { DbService } from '../../core/services/db.service';
import { OcrService } from '../../core/services/ocr.service';
import {
  DuplicateReceiptError,
  ReceiptImportService,
} from '../../core/services/receipt-import.service';
import { ReceiptPdfLimitError, ReceiptPdfService } from '../../core/services/receipt-pdf.service';
import { SharedReceipt } from '../../core/services/shared-receipt-inbox.service';
import {
  MAX_RECEIPT_FILE_BYTES,
  fileFingerprint,
  receiptFileKind,
  textFingerprint,
} from '../../core/utils/receipt-fingerprint';
import { SnackbarService } from '../../core/services/snackbar.service';
import {
  MAX_RECEIPT_ITEMS,
  MAX_RECEIPT_NAME,
  MAX_RECEIPT_TEXT,
  RECEIPT_UNITS,
  ReceiptItem,
  normalizedReceiptName,
  parseReceiptText,
  validReceiptItem,
} from '../../core/utils/receipt-parser';

@Component({
  selector: 'pp-receipt-import-dialog',
  standalone: true,
  imports: [
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    TranslocoModule,
  ],
  templateUrl: './receipt-import.dialog.html',
  styleUrls: ['./receipt-import.dialog.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class ReceiptImportDialog {
  private db = inject(DbService);
  private ocr = inject(OcrService);
  private importer = inject(ReceiptImportService);
  private pdf = inject(ReceiptPdfService);
  private shared = inject<SharedReceipt | null>(MAT_DIALOG_DATA, { optional: true });
  private destroyRef = inject(DestroyRef);
  private ref = inject(MatDialogRef<ReceiptImportDialog>);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private readonly userId = this.db.getCurrentUserId();
  private ingredientNames: string[] = [];
  private sourceFileHash?: string;
  private originalText?: string;
  private readonly abort = new AbortController();

  readonly units = RECEIPT_UNITS;
  readonly maxItems = MAX_RECEIPT_ITEMS;
  readonly maxName = MAX_RECEIPT_NAME;
  readonly maxText = MAX_RECEIPT_TEXT;
  readonly reading = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly duplicate = signal(false);
  receiptText = '';
  rows: ReceiptItem[] = [];

  constructor() {
    try {
      this.ingredientNames = this.importer.ownIngredients().map(ingredient => ingredient.name);
    } catch {
      this.error.set('receiptImport.ingredientsUnavailable');
    }
    this.destroyRef.onDestroy(() => this.abort.abort());
    if (this.shared) {
      if ('file' in this.shared) void this.loadFile(this.shared.file);
      else {
        this.onTextChange(this.shared.text);
        this.parse();
      }
    }
  }

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) await this.loadFile(file);
  }

  async loadFile(file: File): Promise<void> {
    if (this.reading() || this.saving()) return;
    this.clearReceipt();
    const kind = receiptFileKind(file);
    if (!kind) {
      this.error.set('receiptImport.unsupportedFile');
      return;
    }
    if (file.size === 0 || file.size > MAX_RECEIPT_FILE_BYTES) {
      this.error.set('receiptImport.invalidFileSize');
      return;
    }

    this.reading.set(true);
    try {
      this.sourceFileHash = await fileFingerprint(file);
      if (this.destroyRef.destroyed) return;
      if (this.importer.isDuplicate({ file: this.sourceFileHash })) {
        this.markDuplicate();
        return;
      }
      const content =
        kind === 'text'
          ? await file.text()
          : kind === 'pdf'
            ? await this.pdf.extractText(file, this.abort.signal)
            : await this.ocr.extractReceiptText(file);
      if (this.destroyRef.destroyed) return;
      this.originalText = content;
      this.onTextChange(content);
      this.parse();
      if (content.length <= this.maxText) {
        const hash = await textFingerprint(content);
        if (!this.destroyRef.destroyed && hash && this.importer.isDuplicate({ text: hash })) {
          this.markDuplicate();
        }
      }
    } catch (error) {
      if (!this.destroyRef.destroyed) {
        this.error.set(
          error instanceof ReceiptPdfLimitError
            ? 'receiptImport.pdfLimit'
            : 'receiptImport.readFailed'
        );
      }
    } finally {
      if (!this.destroyRef.destroyed) this.reading.set(false);
    }
  }

  clearReceipt(): void {
    this.sourceFileHash = undefined;
    this.originalText = undefined;
    this.onTextChange('');
  }

  private markDuplicate(): void {
    this.duplicate.set(true);
    this.error.set('receiptImport.duplicate');
  }

  onTextChange(text: string): void {
    this.receiptText = text;
    this.duplicate.set(false);
    this.rows = [];
    this.error.set(null);
  }

  parse(): void {
    if (this.duplicate()) return;
    if (this.receiptText.length > this.maxText) {
      this.error.set('receiptImport.tooLong');
      this.rows = [];
      return;
    }
    const items = parseReceiptText(this.receiptText);
    if (items.length > this.maxItems) {
      this.error.set('receiptImport.tooManyItems');
      this.rows = [];
      return;
    }
    this.rows = items;
    this.error.set(items.length ? null : 'receiptImport.noItems');
  }

  suggestions(name: string): string[] {
    const query = normalizedReceiptName(name);
    if (!query) return [];
    return this.ingredientNames
      .filter(candidate => normalizedReceiptName(candidate).includes(query))
      .slice(0, 8);
  }

  addRow(): void {
    if (!this.duplicate() && this.rows.length < this.maxItems) {
      this.rows.push({ name: '', quantity: 1, unit: 'pcs', source: '' });
      this.error.set(null);
    }
  }

  removeRow(row: ReceiptItem): void {
    this.rows = this.rows.filter(candidate => candidate !== row);
  }

  canSave(): boolean {
    return (
      !this.reading() &&
      !this.saving() &&
      !this.duplicate() &&
      this.rows.length > 0 &&
      this.receiptText.length <= this.maxText &&
      this.rows.length <= this.maxItems &&
      this.rows.every(validReceiptItem)
    );
  }

  async save(): Promise<void> {
    if (!this.canSave()) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      const source = this.originalText?.trim() ? this.originalText : this.receiptText;
      const hash = source.length <= this.maxText ? await textFingerprint(source) : undefined;
      if (this.destroyRef.destroyed) return;
      const count = this.importer.importItems(this.rows, this.userId, {
        file: this.sourceFileHash,
        text: hash,
      });
      this.snackbar.success(this.transloco.translate('receiptImport.added', { count }));
      this.ref.close(true);
    } catch (error) {
      if (!this.destroyRef.destroyed) {
        if (error instanceof DuplicateReceiptError) this.markDuplicate();
        else this.error.set('receiptImport.saveFailed');
      }
    } finally {
      if (!this.destroyRef.destroyed) this.saving.set(false);
    }
  }
}

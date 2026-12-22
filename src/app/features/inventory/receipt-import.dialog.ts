import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { DbService } from '../../core/services/db.service';
import { OcrService } from '../../core/services/ocr.service';
import { ReceiptImportService } from '../../core/services/receipt-import.service';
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

const MAX_FILE_BYTES = 10 * 1024 * 1024;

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
  private destroyRef = inject(DestroyRef);
  private ref = inject(MatDialogRef<ReceiptImportDialog>);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private readonly userId = this.db.getCurrentUserId();
  private ingredientNames: string[] = [];

  readonly units = RECEIPT_UNITS;
  readonly maxItems = MAX_RECEIPT_ITEMS;
  readonly maxName = MAX_RECEIPT_NAME;
  readonly maxText = MAX_RECEIPT_TEXT;
  readonly reading = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  receiptText = '';
  rows: ReceiptItem[] = [];

  constructor() {
    try {
      this.ingredientNames = this.importer.ownIngredients().map(ingredient => ingredient.name);
    } catch {
      this.error.set('receiptImport.ingredientsUnavailable');
    }
  }

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.reading() || this.saving()) return;

    const isText = file.type === 'text/plain' || (!file.type && /\.txt$/i.test(file.name));
    const isImage = /^image\/(?:jpeg|png|webp)$/.test(file.type) ||
      (!file.type && /\.(?:jpe?g|png|webp)$/i.test(file.name));
    if (!isText && !isImage) {
      this.error.set('receiptImport.unsupportedFile');
      return;
    }
    if (file.size === 0 || file.size > MAX_FILE_BYTES) {
      this.error.set('receiptImport.invalidFileSize');
      return;
    }

    this.onTextChange('');
    this.reading.set(true);
    try {
      const content = isText ? await file.text() : await this.ocr.extractReceiptText(file);
      if (this.destroyRef.destroyed) return;
      this.onTextChange(content);
      this.parse();
    } catch {
      if (!this.destroyRef.destroyed) this.error.set('receiptImport.readFailed');
    } finally {
      if (!this.destroyRef.destroyed) this.reading.set(false);
    }
  }

  onTextChange(text: string): void {
    this.receiptText = text;
    this.rows = [];
    this.error.set(null);
  }

  parse(): void {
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
    if (this.rows.length < this.maxItems) {
      this.rows.push({ name: '', quantity: 1, unit: 'pcs', source: '' });
      this.error.set(null);
    }
  }

  removeRow(row: ReceiptItem): void {
    this.rows = this.rows.filter(candidate => candidate !== row);
  }

  canSave(): boolean {
    return !this.reading() && !this.saving() && this.rows.length > 0 &&
      this.rows.length <= this.maxItems && this.rows.every(validReceiptItem);
  }

  save(): void {
    if (!this.canSave()) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      const count = this.importer.importItems(this.rows, this.userId);
      this.snackbar.success(this.transloco.translate('receiptImport.added', { count }));
      this.ref.close(true);
    } catch {
      this.error.set('receiptImport.saveFailed');
    } finally {
      this.saving.set(false);
    }
  }
}

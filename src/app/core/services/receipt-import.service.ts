import { Injectable, inject } from '@angular/core';
import { Ingredient } from '../models/ingredient.model';
import { InventoryItem } from '../models/inventory.model';
import {
  ReceiptFingerprint,
  receiptIdPatterns,
  receiptInventoryId,
  validFingerprint,
} from '../utils/receipt-fingerprint';
import {
  MAX_RECEIPT_ITEMS,
  ReceiptItem,
  normalizedReceiptName,
  validReceiptItem,
} from '../utils/receipt-parser';
import { DataEventsService } from './data-events.service';
import { DbService } from './db.service';

export class DuplicateReceiptError extends Error {}

@Injectable({ providedIn: 'root' })
export class ReceiptImportService {
  private db = inject(DbService);
  private events = inject(DataEventsService);

  /** Match only owned ingredients, never silently change another household member's data. */
  ownIngredients(): Ingredient[] {
    const userId = this.db.getCurrentUserId();
    return this.db
      .queryByUser<Ingredient>('ingredients')
      .filter(ingredient => (ingredient.userId ?? null) === userId);
  }

  /** Detect receipts in the current account, including synced/deleted batches. */
  isDuplicate(fingerprint: ReceiptFingerprint): boolean {
    const patterns = receiptIdPatterns(fingerprint);
    if (!patterns.length) return false;
    const userId = this.db.getCurrentUserId();
    return this.db
      .queryByUser<InventoryItem>(
        'inventory',
        '(' + patterns.map(() => 'id LIKE ?').join(' OR ') + ')',
        patterns,
        true
      )
      .some(row => (row.userId ?? null) === userId);
  }

  /**
   * Confirm a reviewed receipt as new stock batches, preserving all existing
   * batches (and their expiry dates, locations and barcodes). No raw receipt
   * content or prices are written to the database.
   */
  importItems(
    items: readonly ReceiptItem[],
    expectedUserId: string | null,
    fingerprint: ReceiptFingerprint = {}
  ): number {
    if (
      this.db.getCurrentUserId() !== expectedUserId ||
      !validFingerprint(fingerprint) ||
      items.length === 0 ||
      items.length > MAX_RECEIPT_ITEMS ||
      items.some(item => !validReceiptItem(item))
    ) {
      throw new Error('Invalid receipt import');
    }

    const now = new Date().toISOString();
    let createdIngredients = false;

    this.db.transaction(() => {
      // Repeat the check inside the stock transaction: a later import cannot race a review.
      if (this.isDuplicate(fingerprint)) throw new DuplicateReceiptError();
      const byName = new Map(
        this.ownIngredients()
          .sort((a, b) => a.id.localeCompare(b.id))
          .map(ingredient => [normalizedReceiptName(ingredient.name), ingredient.id])
      );

      for (const [index, item] of items.entries()) {
        const name = item.name.trim().replace(/\s+/g, ' ');
        const key = normalizedReceiptName(name);
        let ingredientId = byName.get(key);
        if (!ingredientId) {
          ingredientId = `ing-${crypto.randomUUID()}`;
          this.db.createIngredient({
            id: ingredientId,
            name,
            categoryId: null,
            defaultShelfLifeDays: null,
            notifyStartDays: 3,
            notifyRepeatDays: 1,
          });
          byName.set(key, ingredientId);
          createdIngredients = true;
        }

        this.db.createInventoryItem({
          id: receiptInventoryId(fingerprint, expectedUserId, index),
          ingredientId,
          quantity: item.quantity,
          unit: item.unit,
          minRestock: 0,
          expiry: null,
          location: null,
          barcode: null,
          createdAt: now,
          updatedAt: now,
        });
      }
    });

    // Emit only after the entire import commits, for list refresh and data sync.
    if (createdIngredients) this.events.emit('ingredients', 'create');
    this.events.emit('inventory', 'create');
    return items.length;
  }
}

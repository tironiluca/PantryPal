import { Injectable, inject } from '@angular/core';
import { Ingredient } from '../models/ingredient.model';
import {
  MAX_RECEIPT_ITEMS,
  ReceiptItem,
  normalizedReceiptName,
  validReceiptItem,
} from '../utils/receipt-parser';
import { DataEventsService } from './data-events.service';
import { DbService } from './db.service';

@Injectable({ providedIn: 'root' })
export class ReceiptImportService {
  private db = inject(DbService);
  private events = inject(DataEventsService);

  /** Match only owned ingredients, never silently change another household member's data. */
  ownIngredients(): Ingredient[] {
    const userId = this.db.getCurrentUserId();
    return this.db.queryByUser<Ingredient>('ingredients')
      .filter(ingredient => (ingredient.userId ?? null) === userId);
  }

  /**
   * Confirm a reviewed receipt as new stock batches, preserving all existing
   * batches (and their expiry dates, locations and barcodes). No raw receipt
   * content or prices are written to the database.
   */
  importItems(items: readonly ReceiptItem[], expectedUserId: string | null): number {
    if (
      this.db.getCurrentUserId() !== expectedUserId ||
      items.length === 0 ||
      items.length > MAX_RECEIPT_ITEMS ||
      items.some(item => !validReceiptItem(item))
    ) {
      throw new Error('Invalid receipt import');
    }

    const now = new Date().toISOString();
    let createdIngredients = false;

    this.db.transaction(() => {
      const byName = new Map(
        this.ownIngredients()
          .sort((a, b) => a.id.localeCompare(b.id))
          .map(ingredient => [normalizedReceiptName(ingredient.name), ingredient.id])
      );

      for (const item of items) {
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
          id: `inv-${crypto.randomUUID()}`,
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

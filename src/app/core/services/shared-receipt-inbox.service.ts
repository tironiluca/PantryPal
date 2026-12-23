import { Injectable } from '@angular/core';
import { openDB } from 'idb';
import { MAX_RECEIPT_FILE_BYTES, receiptFileKind } from '../utils/receipt-fingerprint';
import { MAX_RECEIPT_TEXT } from '../utils/receipt-parser';

const DB = 'pantrypal-share-inbox';
const STORE = 'receipts';
const TTL = 15 * 60 * 1000;
const PENDING = 'pp-pending-shared-receipt';
const TOKEN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export type SharedReceipt = { file: File } | { text: string };
export type SharedReceiptResult =
  { receipt: SharedReceipt } | { error: 'unsupported' | 'size' | 'failed' | 'expired' } | null;
type InboxEntry = { createdAt: number; file?: File; text?: string };

@Injectable({ providedIn: 'root' })
export class SharedReceiptInboxService {
  private pending: string | null = null;

  /** Capture the opaque key at startup, before the auth guard can redirect to
   * login. Only the key is kept in this tab, never the receipt content. */
  captureNavigation(): void {
    const url = new URL(window.location.href);
    if (url.pathname !== '/home/inventory') return;
    const id = url.searchParams.get('sharedReceipt');
    const error = url.searchParams.get('shareError');
    const token =
      id && TOKEN.test(id)
        ? id
        : error && ['unsupported', 'size', 'failed'].includes(error)
          ? 'error:' + error
          : null;
    if (!token) return;
    this.pending = token;
    try {
      sessionStorage.setItem(PENDING, token);
    } catch {
      /* in-memory fallback for an authenticated tab */
    }
    url.searchParams.delete('sharedReceipt');
    url.searchParams.delete('shareError');
    history.replaceState(history.state, '', url.href);
  }

  /** Take ownership once, delete the transient file even on a failed validation,
   * and purge abandoned shares. Never fetch a receipt URL from another site. */
  async take(): Promise<SharedReceiptResult> {
    this.captureNavigation();
    let token = this.pending;
    this.pending = null;
    try {
      token ??= sessionStorage.getItem(PENDING);
      sessionStorage.removeItem(PENDING);
    } catch {
      /* storage disabled */
    }

    if (token?.startsWith('error:')) {
      const error = token.slice(6);
      if (error === 'unsupported' || error === 'size' || error === 'failed') return { error };
      return { error: 'failed' };
    }
    if (token && !TOKEN.test(token)) token = null;

    try {
      const db = await openDB(DB, 1, {
        upgrade(database) {
          database.createObjectStore(STORE);
        },
      });
      try {
        const tx = db.transaction(STORE, 'readwrite');
        const entry = token ? ((await tx.store.get(token)) as InboxEntry | undefined) : undefined;
        if (token) await tx.store.delete(token);
        let cursor = await tx.store.openCursor();
        while (cursor) {
          if (!Number.isFinite(cursor.value.createdAt) || Date.now() - cursor.value.createdAt > TTL)
            await cursor.delete();
          cursor = await cursor.continue();
        }
        await tx.done;
        if (!token) return null;
        if (!entry || !Number.isFinite(entry.createdAt) || Date.now() - entry.createdAt > TTL) {
          return { error: 'expired' };
        }
        if (
          entry.file &&
          receiptFileKind(entry.file) &&
          entry.file.size > 0 &&
          entry.file.size <= MAX_RECEIPT_FILE_BYTES
        )
          return { receipt: { file: entry.file } };
        if (
          typeof entry.text === 'string' &&
          entry.text.trim() &&
          entry.text.length <= MAX_RECEIPT_TEXT &&
          !/^https?:\/\/\S+$/i.test(entry.text.trim())
        ) {
          return { receipt: { text: entry.text } };
        }
        return { error: 'unsupported' };
      } finally {
        db.close();
      }
    } catch {
      return token ? { error: 'failed' } : null;
    }
  }
}

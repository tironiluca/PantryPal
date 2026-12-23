import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import { deleteDB, openDB } from 'idb';

const DB = 'pantrypal-share-inbox';
const origin = 'https://pantrypal.test';

describe('share target service worker', () => {
  let handle: (event: unknown) => void;
  let importScripts: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    await deleteDB(DB);
    importScripts = vi.fn();
    runInNewContext(readFileSync('src/share-target-sw.js', 'utf8'), {
      self: {
        location: { origin },
        addEventListener: (_name: string, callback: typeof handle) => {
          handle = callback;
        },
      },
      indexedDB,
      crypto: webcrypto,
      URL,
      Response,
      importScripts,
    });
  });
  afterEach(async () => {
    await deleteDB(DB);
  });

  function dispatch(method: string, path: string, text?: string) {
    const event = {
      request: {
        url: origin + path,
        method,
        headers: new Headers(),
        formData: async () => ({ getAll: () => [], get: () => text }),
      },
      stopImmediatePropagation: vi.fn(),
      respondWith: vi.fn<(response: Promise<Response>) => void>(),
    };
    handle(event);
    return event;
  }

  it('only intercepts the intended POST and keeps Angular service worker behavior', () => {
    expect(importScripts).toHaveBeenCalledWith('./ngsw-worker.js');
    expect(dispatch('GET', '/receive-receipt').respondWith).not.toHaveBeenCalled();
    expect(dispatch('POST', '/other').respondWith).not.toHaveBeenCalled();
  });

  it('stores shared receipt content locally and redirects with only an opaque ID', async () => {
    const event = dispatch('POST', '/receive-receipt', 'LATTE 1,20');
    expect(event.stopImmediatePropagation).toHaveBeenCalledOnce();
    const response = await event.respondWith.mock.calls[0][0];
    expect(response.status).toBe(303);
    const url = new URL(response.headers.get('Location')!);
    expect(url.pathname).toBe('/home/inventory');
    expect(url.href).not.toContain('LATTE');
    const db = await openDB(DB, 1);
    expect(await db.get('receipts', url.searchParams.get('sharedReceipt')!)).toMatchObject({
      text: 'LATTE 1,20',
    });
    db.close();
  });

  it('rejects URL-only and oversized shares without creating an intake key', async () => {
    for (const [value, error] of [
      ['https://example.test/receipt', 'unsupported'],
      ['a'.repeat(50_001), 'size'],
    ]) {
      const event = dispatch('POST', '/receive-receipt', value);
      const response = await event.respondWith.mock.calls[0][0];
      expect(new URL(response.headers.get('Location')!).searchParams.get('shareError')).toBe(error);
    }
  });
});

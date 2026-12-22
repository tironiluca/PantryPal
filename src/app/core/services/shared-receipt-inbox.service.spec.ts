import 'fake-indexeddb/auto';
import { deleteDB, openDB } from 'idb';
import { SharedReceiptInboxService } from './shared-receipt-inbox.service';

const DB = 'pantrypal-share-inbox';
const STORE = 'receipts';
const ID = 'd673e22c-d5b5-48a5-b5cc-63f7ec97dc73';

async function put(entry: { text: string; createdAt: number }) {
  const db = await openDB(DB, 1, {
    upgrade(database) {
      database.createObjectStore(STORE);
    },
  });
  await db.put(STORE, entry, ID);
  db.close();
}

describe('SharedReceiptInboxService', () => {
  beforeEach(async () => {
    await deleteDB(DB);
    sessionStorage.clear();
    history.replaceState(null, '', '/home/inventory');
  });
  afterEach(async () => {
    await deleteDB(DB);
    sessionStorage.clear();
  });

  it('captures an opaque key before navigation and consumes a receipt exactly once', async () => {
    await put({ text: 'LATTE 1,20', createdAt: Date.now() });
    history.replaceState(null, '', '/home/inventory?sharedReceipt=' + ID);
    new SharedReceiptInboxService().captureNavigation();
    expect(location.search).toBe('');
    history.replaceState(null, '', '/auth/login');
    const service = new SharedReceiptInboxService();
    expect(await service.take()).toEqual({ receipt: { text: 'LATTE 1,20' } });
    expect(await service.take()).toBeNull();
    history.replaceState(null, '', '/home/inventory?sharedReceipt=' + ID);
    expect(await service.take()).toEqual({ error: 'expired' });
  });

  it('purges abandoned expired entries even without a pending share', async () => {
    await put({ text: 'LATTE 1,20', createdAt: Date.now() - 16 * 60_000 });
    const service = new SharedReceiptInboxService();
    expect(await service.take()).toBeNull();
    history.replaceState(null, '', '/home/inventory?sharedReceipt=' + ID);
    expect(await service.take()).toEqual({ error: 'expired' });
  });

  it('rejects links rather than fetching them and consumes share errors', async () => {
    await put({ text: 'https://example.test/receipt', createdAt: Date.now() });
    history.replaceState(null, '', '/home/inventory?sharedReceipt=' + ID);
    const service = new SharedReceiptInboxService();
    expect(await service.take()).toEqual({ error: 'unsupported' });
    history.replaceState(null, '', '/home/inventory?shareError=size');
    expect(await service.take()).toEqual({ error: 'size' });
    expect(await service.take()).toBeNull();
  });
});

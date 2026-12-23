/* PantryPal Web Share Target. This listener runs before Angular's worker so
 * shared files are not posted to the hosting server. Only this one route is
 * intercepted; Angular continues to handle the rest of the PWA lifecycle. */
const SHARE_DB = 'pantrypal-share-inbox';
const SHARE_STORE = 'receipts';
const SHARE_TTL = 15 * 60 * 1000;
const SHARE_MAX_BYTES = 10 * 1024 * 1024;
const SHARE_MAX_TEXT = 50_000;

function openShareDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SHARE_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(SHARE_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function supportedFile(file) {
  return (
    /^(application\/pdf|text\/plain|image\/(jpeg|png|webp))$/.test(file.type) ||
    ((!file.type || file.type === 'application/octet-stream') &&
      /\.(pdf|txt|jpe?g|png|webp)$/i.test(file.name))
  );
}

function redirectShare(params) {
  const url = new URL('/home/inventory', self.location.origin);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return Response.redirect(url.href, 303);
}

async function receiveReceipt(request) {
  try {
    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (contentLength > SHARE_MAX_BYTES + 128 * 1024) return redirectShare({ shareError: 'size' });
    const data = await request.formData();
    const files = data.getAll('receipt').filter(value => typeof value !== 'string');
    const text = data.get('text');
    if (files.length > 1) return redirectShare({ shareError: 'unsupported' });
    let payload;
    if (files.length === 1) {
      const file = files[0];
      if (!supportedFile(file)) return redirectShare({ shareError: 'unsupported' });
      if (!file.size || file.size > SHARE_MAX_BYTES) return redirectShare({ shareError: 'size' });
      payload = { file, createdAt: Date.now() };
    } else if (typeof text === 'string' && text.trim()) {
      if (text.length > SHARE_MAX_TEXT) return redirectShare({ shareError: 'size' });
      // Link-only shares are not fetched. Accept pasted receipt content only.
      if (/^https?:\/\/\S+$/i.test(text.trim()))
        return redirectShare({ shareError: 'unsupported' });
      payload = { text, createdAt: Date.now() };
    } else {
      return redirectShare({ shareError: 'unsupported' });
    }

    const id = crypto.randomUUID();
    const db = await openShareDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(SHARE_STORE, 'readwrite');
        const store = tx.objectStore(SHARE_STORE);
        // Keep only unexpired content awaiting its explicit navigation.
        const cursor = store.openCursor();
        cursor.onsuccess = () => {
          const entry = cursor.result;
          if (!entry) {
            store.put(payload, id);
            return;
          }
          if (Date.now() - entry.value.createdAt > SHARE_TTL) entry.delete();
          entry.continue();
        };
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
    return redirectShare({ sharedReceipt: id });
  } catch {
    return redirectShare({ shareError: 'failed' });
  }
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (
    event.request.method === 'POST' &&
    url.origin === self.location.origin &&
    url.pathname === '/receive-receipt'
  ) {
    event.stopImmediatePropagation();
    event.respondWith(receiveReceipt(event.request));
  }
});

importScripts('./ngsw-worker.js');

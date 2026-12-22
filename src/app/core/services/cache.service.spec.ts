import { openDB } from 'idb';
import { CacheService } from './cache.service';

vi.mock('idb', () => ({ openDB: vi.fn() }));

describe('CacheService', () => {
  let service: CacheService;
  let db: {
    get: ReturnType<typeof vi.fn>;
    put: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
    getAll: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    service = new CacheService();
    db = {
      get: vi.fn(),
      put: vi.fn(),
      delete: vi.fn(),
      clear: vi.fn(),
      getAll: vi.fn(),
    };
    (service as any).db = db;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(Date, 'now').mockReturnValue(10_000);
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns cached data and null for a cache miss', async () => {
    db.get.mockResolvedValueOnce({ barcode: 'milk', data: { name: 'Milk' }, timestamp: 9_000 });
    db.get.mockResolvedValueOnce(undefined);

    await expect(service.get('milk', 2_000)).resolves.toEqual({ name: 'Milk' });
    await expect(service.get('missing')).resolves.toBeNull();
  });

  it('deletes and returns null for expired entries', async () => {
    db.get.mockResolvedValue({ barcode: 'milk', data: { name: 'Milk' }, timestamp: 1_000 });

    await expect(service.get('milk', 2_000)).resolves.toBeNull();
    expect(db.delete).toHaveBeenCalledWith('products', 'milk');
  });

  it('writes, clears, and reports cache statistics', async () => {
    await service.set('milk', { name: 'Milk' });
    expect(db.put).toHaveBeenCalledWith('products', {
      barcode: 'milk',
      data: { name: 'Milk' },
      timestamp: 10_000,
    });

    db.getAll.mockResolvedValue([{ timestamp: 8_000 }, { timestamp: 12_000 }]);
    await expect(service.getStats()).resolves.toEqual({ count: 2, oldestEntry: 8_000 });

    await service.clear();
    expect(db.clear).toHaveBeenCalledWith('products');
    await service.delete('milk');
    expect(db.delete).toHaveBeenCalledWith('products', 'milk');
  });

  it('returns safe fallback values when cache operations fail', async () => {
    db.get.mockRejectedValue(new Error('read failed'));
    db.put.mockRejectedValue(new Error('write failed'));
    db.getAll.mockRejectedValue(new Error('stats failed'));

    await expect(service.get('milk')).resolves.toBeNull();
    await expect(service.set('milk', {})).resolves.toBeUndefined();
    await expect(service.getStats()).resolves.toEqual({ count: 0, oldestEntry: null });
  });

  describe('opening', () => {
    beforeEach(() => {
      service = new CacheService();
      vi.mocked(openDB).mockReset().mockResolvedValue(db as never);
    });

    it('opens once, on the first use, and creates the store when it is missing', async () => {
      db.get.mockResolvedValue(undefined);
      db.getAll.mockResolvedValue([]);
      await Promise.all([service.init(), service.get('milk'), service.set('milk', {}), service.getStats()]);
      expect(openDB).toHaveBeenCalledTimes(1);

      const upgrade = vi.mocked(openDB).mock.calls[0][2]!.upgrade as (db: unknown) => void;
      const createObjectStore = vi.fn();
      upgrade({ objectStoreNames: { contains: () => true }, createObjectStore });
      expect(createObjectStore).not.toHaveBeenCalled();
      upgrade({ objectStoreNames: { contains: () => false }, createObjectStore });
      expect(createObjectStore).toHaveBeenCalledWith('products', { keyPath: 'barcode' });
    });

    it('works without a cache when the browser refuses one, and tries again later', async () => {
      vi.mocked(openDB).mockRejectedValue(new Error('private window'));
      await expect(service.get('milk')).resolves.toBeNull();
      await expect(service.set('milk', {})).resolves.toBeUndefined();
      await expect(service.getStats()).resolves.toEqual({ count: 0, oldestEntry: null });
      await expect(service.delete('milk')).resolves.toBeUndefined();
      await expect(service.clear()).resolves.toBeUndefined();
      expect(db.put).not.toHaveBeenCalled();

      vi.mocked(openDB).mockResolvedValue(db as never);
      await service.set('milk', {});
      expect(db.put).toHaveBeenCalled();
    });
  });

  it('does not fail when removing fails', async () => {
    db.delete.mockRejectedValue(new Error('locked'));
    db.clear.mockRejectedValue(new Error('locked'));
    await expect(service.delete('milk')).resolves.toBeUndefined();
    await expect(service.clear()).resolves.toBeUndefined();
  });
});

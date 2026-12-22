import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { CacheService } from './cache.service';
import { ProductsService } from './products.service';
import { HttpClient } from '@angular/common/http';

describe('ProductsService', () => {
  it('never sends a code that no product can have', async () => {
    const cache = { init: vi.fn(async () => undefined), get: vi.fn(), set: vi.fn() };
    const http = { get: vi.fn() };
    TestBed.configureTestingModule({
      providers: [{ provide: CacheService, useValue: cache }, { provide: HttpClient, useValue: http }],
    });
    const service = TestBed.inject(ProductsService);

    for (const code of ['PP-7K3M9Q2X', 'https://example.com/pasta', '']) {
      await expect(firstValueFrom(service.byBarcode(code))).resolves.toEqual({ status: 0 });
    }
    expect(http.get).not.toHaveBeenCalled();
  });

  it('waits for cache initialization before reading or fetching a product', async () => {
    let resolveInit!: () => void;
    const cacheInit = new Promise<void>(resolve => {
      resolveInit = resolve;
    });
    const cache = {
      init: vi.fn(() => cacheInit),
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn(),
    };
    const http = {
      get: vi.fn().mockReturnValue(of({ status: 0 })),
    };

    TestBed.configureTestingModule({
      providers: [
        ProductsService,
        { provide: CacheService, useValue: cache },
        { provide: HttpClient, useValue: http },
      ],
    });

    const service = TestBed.inject(ProductsService);
    const lookup = firstValueFrom(service.byBarcode('0123456789012'));

    expect(cache.get).not.toHaveBeenCalled();
    resolveInit();
    await lookup;

    expect(cache.get).toHaveBeenCalledWith('0123456789012');
  });

  describe('lookups', () => {
    const product = { status: 1, product: { product_name: 'Oats' } };
    let cache: Record<'init' | 'get' | 'set' | 'clear' | 'getStats', ReturnType<typeof vi.fn>>;
    let http: { get: ReturnType<typeof vi.fn> };
    let service: ProductsService;

    beforeEach(() => {
      vi.spyOn(console, 'log').mockImplementation(() => undefined);
      cache = {
        init: vi.fn(async () => undefined),
        get: vi.fn(async () => null),
        set: vi.fn(),
        clear: vi.fn(async () => undefined),
        getStats: vi.fn(async () => ({ count: 2, oldestEntry: 5 })),
      };
      http = { get: vi.fn(() => of(product)) };
      TestBed.configureTestingModule({
        providers: [{ provide: CacheService, useValue: cache }, { provide: HttpClient, useValue: http }],
      });
      service = TestBed.inject(ProductsService);
    });

    afterEach(() => vi.restoreAllMocks());

    it('answers from the cache without a request', async () => {
      cache.get.mockResolvedValue(product);
      await expect(firstValueFrom(service.byBarcode('8001234567890'))).resolves.toEqual(product);
      expect(http.get).not.toHaveBeenCalled();
    });

    it('remembers a product it found, and only then', async () => {
      await firstValueFrom(service.byBarcode('8001234567890'));
      expect(cache.set).toHaveBeenCalledWith('8001234567890', product);

      cache.set.mockClear();
      http.get.mockReturnValue(of({ status: 0 }));
      await firstValueFrom(service.byBarcode('8001234567891'));
      expect(cache.set).not.toHaveBeenCalled();
    });

    it('escapes what the user typed in a search', async () => {
      await firstValueFrom(service.searchByName('  mac & cheese '));
      expect(http.get.mock.calls[0][0]).toContain('search_terms=mac%20%26%20cheese&json=true');
    });

    it('clears the cache and says what it holds', async () => {
      await service.clearCache();
      expect(cache.clear).toHaveBeenCalled();
      await expect(service.getCacheStats()).resolves.toEqual({ count: 2, oldestEntry: 5 });
    });
  });
});

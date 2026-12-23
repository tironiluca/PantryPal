import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { AuthService } from './auth.service';
import { DbService } from './db.service';
import { NotificationsService } from './notifications.service';
import { fakeTransloco } from '../../../testing/transloco-testing';
import { resolveDateLocale } from './locale-date-adapter';

function bare(): NotificationsService & Record<string, any> {
  const service = Object.create(NotificationsService.prototype) as NotificationsService & Record<string, any>;
  service.transloco = fakeTransloco();
  return service;
}

describe('NotificationsService', () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('requestPermission', () => {
    it('returns false when the Notification API is unavailable', async () => {
      vi.stubGlobal('Notification', undefined);
      const service = bare();
      await expect(service.requestPermission()).resolves.toBe(false);
    });

    it('returns true without prompting when permission is already granted', async () => {
      const request = vi.fn();
      vi.stubGlobal('Notification', { permission: 'granted', requestPermission: request });
      const service = bare();
      await expect(service.requestPermission()).resolves.toBe(true);
      expect(request).not.toHaveBeenCalled();
    });

    it('prompts and resolves true when the user grants permission', async () => {
      vi.stubGlobal('Notification', {
        permission: 'default',
        requestPermission: vi.fn(async () => 'granted'),
      });
      const service = bare();
      await expect(service.requestPermission()).resolves.toBe(true);
    });

    it('resolves false when the user denies permission', async () => {
      vi.stubGlobal('Notification', {
        permission: 'default',
        requestPermission: vi.fn(async () => 'denied'),
      });
      const service = bare();
      await expect(service.requestPermission()).resolves.toBe(false);
    });
  });

  describe('checkAndNotify', () => {
    beforeEach(() => vi.stubGlobal('Notification', { permission: 'granted' }));

    function withServiceWorker(showNotification = vi.fn()) {
      vi.stubGlobal('navigator', {
        ...navigator,
        serviceWorker: { getRegistration: vi.fn(async () => ({ showNotification })) },
      });
      return showNotification;
    }

    it('does not notify for an item that has not entered its notify window', async () => {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const showNotification = withServiceWorker();
      const service = bare();
      service.db = {
        getExpiringInventory: () => [
          { id: 'inv-1', name: 'Milk', expiry: '2026-01-10', notifyStartDays: 3 },
        ],
      };

      await service.checkAndNotify();

      expect(showNotification).not.toHaveBeenCalled();
    });

    it('notifies once an item enters its notify window and records the timestamp', async () => {
      vi.setSystemTime(new Date('2026-01-08T00:00:00Z'));
      const showNotification = withServiceWorker();
      const service = bare();
      service.db = {
        getExpiringInventory: () => [
          { id: 'inv-1', name: 'Milk', expiry: '2026-01-10', notifyStartDays: 3 },
        ],
      };

      await service.checkAndNotify();

      expect(showNotification).toHaveBeenCalledWith('Expiring soon', {
        body: `Milk expires on ${new Date(2026, 0, 10).toLocaleDateString(resolveDateLocale('en'))}`,
      });
      expect(localStorage.getItem('notified:inv-1')).toBeTruthy();
    });

    it('says that an item has expired once its day is over', async () => {
      vi.setSystemTime(new Date(2026, 0, 12, 9));
      const showNotification = withServiceWorker();
      const service = bare();
      service.db = { getExpiringInventory: () => [{ id: 'inv-1', name: 'Milk', expiry: '2026-01-10' }] };

      await service.checkAndNotify();

      expect(showNotification).toHaveBeenCalledWith('Expired', {
        body: `Milk expired on ${new Date(2026, 0, 10).toLocaleDateString(resolveDateLocale('en'))}`,
      });
    });

    it('names an item that is not linked to an ingredient by what was typed', async () => {
      vi.setSystemTime(new Date(2026, 0, 10, 9));
      const showNotification = withServiceWorker();
      const service = bare();
      service.db = { getExpiringInventory: () => [{ id: 'inv-1', ingredientId: 'Leftover soup', name: null, expiry: '2026-01-10' }] };

      await service.checkAndNotify();

      expect(showNotification.mock.calls[0][1].body).toMatch(/^Leftover soup expires on/);
    });

    it.each([
      ['notifications are not allowed', 'denied', () => ({ showNotification: vi.fn() })],
      ['no service worker is registered yet', 'granted', () => undefined],
      ['showing it fails', 'granted', () => ({ showNotification: vi.fn().mockRejectedValue(new TypeError('No active registration')) })],
    ])('does not count a notice as sent when %s', async (_why, permission, registration) => {
      vi.setSystemTime(new Date(2026, 0, 10, 9));
      vi.stubGlobal('Notification', { permission });
      vi.stubGlobal('navigator', { ...navigator, serviceWorker: { getRegistration: vi.fn(async () => registration()) } });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const service = bare();
      service.db = { getExpiringInventory: () => [{ id: 'inv-1', name: 'Milk', expiry: '2026-01-10' }] };

      await service.checkAndNotify();

      expect(localStorage.getItem('notified:inv-1')).toBeNull();
    });

    it('starts at midnight where the user is, not in UTC', async () => {
      const showNotification = withServiceWorker();
      const service = bare();
      service.db = { getExpiringInventory: () => [{ id: 'inv-1', name: 'Milk', expiry: '2026-03-10', notifyStartDays: 3 }] };

      vi.setSystemTime(new Date(2026, 2, 6, 23, 59));
      await service.checkAndNotify();
      expect(showNotification).not.toHaveBeenCalled();
      vi.setSystemTime(new Date(2026, 2, 7, 0, 1));
      await service.checkAndNotify();
      expect(showNotification).toHaveBeenCalledTimes(1);
    });

    it('does not re-notify before the repeat window has elapsed', async () => {
      vi.setSystemTime(new Date('2026-01-08T00:00:00Z'));
      localStorage.setItem('notified:inv-1', String(Date.now() - 1000));
      const showNotification = withServiceWorker();
      const service = bare();
      service.db = {
        getExpiringInventory: () => [
          { id: 'inv-1', name: 'Milk', expiry: '2026-01-10', notifyStartDays: 3, notifyRepeatDays: 1 },
        ],
      };

      await service.checkAndNotify();

      expect(showNotification).not.toHaveBeenCalled();
    });

    it('re-notifies once the repeat window has elapsed', async () => {
      vi.setSystemTime(new Date('2026-01-08T00:00:00Z'));
      localStorage.setItem('notified:inv-1', String(Date.now() - 2 * 864e5));
      const showNotification = withServiceWorker();
      const service = bare();
      service.db = {
        getExpiringInventory: () => [
          { id: 'inv-1', name: 'Milk', expiry: '2026-01-10', notifyStartDays: 3, notifyRepeatDays: 1 },
        ],
      };

      await service.checkAndNotify();

      expect(showNotification).toHaveBeenCalledTimes(1);
    });

    it('skips notification delivery when no service worker is registered', async () => {
      vi.setSystemTime(new Date('2026-01-08T00:00:00Z'));
      const navWithoutServiceWorker: any = { ...navigator };
      delete navWithoutServiceWorker.serviceWorker;
      vi.stubGlobal('navigator', navWithoutServiceWorker);
      const service = bare();
      service.db = {
        getExpiringInventory: () => [
          { id: 'inv-1', name: 'Milk', expiry: '2026-01-10', notifyStartDays: 3 },
        ],
      };

      await expect(service.checkAndNotify()).resolves.toBeUndefined();
      expect(localStorage.getItem('notified:inv-1')).toBeNull();
    });
  });

  describe('start', () => {
    const HOUR = 60 * 60 * 1000;

    function create(signedIn: boolean, permission = 'granted') {
      vi.useFakeTimers();
      const isAuthenticated = signal(signedIn);
      const ask = vi.fn(async () => 'granted');
      vi.stubGlobal('Notification', { permission, requestPermission: ask });
      TestBed.configureTestingModule({
        providers: [
          { provide: AuthService, useValue: { isAuthenticated } },
          { provide: DbService, useValue: {} },
          { provide: TranslocoService, useValue: fakeTransloco() },
        ],
      });
      const service = TestBed.inject(NotificationsService);
      const check = vi.spyOn(service, 'checkAndNotify').mockResolvedValue();
      const settle = () => {
        TestBed.tick();
        return vi.advanceTimersByTimeAsync(0);
      };
      return { service, isAuthenticated, ask, check, settle };
    }

    afterEach(() => vi.useRealTimers());

    it('waits for the database, then checks at once and every hour', async () => {
      const { service, check, settle } = create(true);
      await settle();
      expect(check).not.toHaveBeenCalled();

      service.start();
      await settle();
      expect(check).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(2 * HOUR);
      expect(check).toHaveBeenCalledTimes(3);
    });

    it('begins when the user signs in, stops when they sign out, and begins again', async () => {
      const { service, isAuthenticated, ask, check, settle } = create(false, 'default');
      service.start();
      await settle();
      await vi.advanceTimersByTimeAsync(2 * HOUR);
      expect(ask).not.toHaveBeenCalled();
      expect(check).not.toHaveBeenCalled();

      isAuthenticated.set(true);
      await settle();
      expect(ask).toHaveBeenCalledTimes(1);
      expect(check).toHaveBeenCalledTimes(1);

      isAuthenticated.set(false);
      await settle();
      await vi.advanceTimersByTimeAsync(2 * HOUR);
      expect(check).toHaveBeenCalledTimes(1);

      isAuthenticated.set(true);
      await settle();
      expect(check).toHaveBeenCalledTimes(2);
    });

    it('survives a failed check', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { service, check, settle } = create(true);
      check.mockRejectedValueOnce(new Error('database closed'));
      service.start();
      await settle();
      expect(error).toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(HOUR);
      expect(check).toHaveBeenCalledTimes(2);
    });
  });
});

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { authGuard, guestGuard } from './auth.guard';
import { AuthService } from '../services/auth.service';

describe('auth guards', () => {
  let router: { navigate: ReturnType<typeof vi.fn> };
  let auth: {
    loading: ReturnType<typeof signal<boolean>>;
    isAuthenticated: ReturnType<typeof signal<boolean>>;
    linkError: () => string | null;
  };

  beforeEach(() => {
    router = { navigate: vi.fn() };
    auth = { loading: signal(false), isAuthenticated: signal(false), linkError: () => null };
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: Router, useValue: router },
      ],
    });
  });

  it('redirects unauthenticated users and preserves the return URL', async () => {
    const result = await TestBed.runInInjectionContext(() =>
      authGuard({} as never, { url: '/home/inventory' } as never)
    );

    expect(result).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/auth/login'], {
      queryParams: { returnUrl: '/home/inventory' },
    });
  });

  it('leaves the answer of a failed link out of the return URL', async () => {
    auth.linkError = () => 'signInNotCompleted';
    await TestBed.runInInjectionContext(() =>
      authGuard({} as never, { url: '/home/inventory?error=x#error=access_denied&error_description=No' } as never)
    );
    expect(router.navigate).toHaveBeenCalledWith(['/auth/login'], { queryParams: { returnUrl: '/home/inventory' } });
  });

  it('allows authenticated users through the auth guard', async () => {
    auth.isAuthenticated.set(true);

    const result = await TestBed.runInInjectionContext(() =>
      authGuard({} as never, { url: '/home' } as never)
    );

    expect(result).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('redirects authenticated users away from guest routes', async () => {
    auth.isAuthenticated.set(true);

    const result = await TestBed.runInInjectionContext(() =>
      guestGuard({} as never, { url: '/auth/login' } as never)
    );

    expect(result).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/home']);
  });

  describe('while the session is still being restored', () => {
    const start = (guard: typeof authGuard) =>
      TestBed.runInInjectionContext(() => guard({} as never, { url: '/home/cart' } as never)) as Promise<boolean>;

    beforeEach(() => {
      vi.useFakeTimers();
      auth.loading.set(true);
    });

    afterEach(() => vi.useRealTimers());

    it('waits, so a signed-in user who reloads is not sent to the login page', async () => {
      const [home, login] = [start(authGuard), start(guestGuard)];
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(1000);
      expect(router.navigate).not.toHaveBeenCalled();

      auth.isAuthenticated.set(true);
      auth.loading.set(false);
      TestBed.tick();
      await expect(home).resolves.toBe(true);
      await expect(login).resolves.toBe(false);
      expect(router.navigate.mock.calls).toEqual([[['/home']]]);
    });

    it('gives up after five seconds and treats the user as signed out', async () => {
      const [home, login] = [start(authGuard), start(guestGuard)];
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(5000);
      await expect(home).resolves.toBe(false);
      await expect(login).resolves.toBe(true);
      expect(router.navigate.mock.calls).toEqual([[['/auth/login'], { queryParams: { returnUrl: '/home/cart' } }]]);
    });
  });
});

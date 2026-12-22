import { TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { HomeComponent } from './home.component';
import { SyncService } from '../services/sync.service';
import { AuthService } from '../services/auth.service';
import { translocoTesting } from '../../../testing/transloco-testing';

@Component({ standalone: true, template: '<p>Pantry page</p>' })
class PageComponent {}

describe('HomeComponent', () => {
  const startAutoSync = vi.fn();

  function setup(isAuthenticated: boolean) {
    startAutoSync.mockClear();
    TestBed.configureTestingModule({
      imports: [HomeComponent, MatIconTestingModule, translocoTesting()],
      providers: [
        provideRouter([{ path: 'home', component: HomeComponent, children: [{ path: 'inventory', component: PageComponent }] }]),
        { provide: SyncService, useValue: { startAutoSync } },
        { provide: AuthService, useValue: { isAuthenticated: () => isAuthenticated } },
      ],
    });
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('starts auto-sync when the user is authenticated', () => {
    setup(true);
    expect(startAutoSync).toHaveBeenCalledWith(5);
  });

  it('does not start auto-sync for an unauthenticated user', () => {
    setup(false);
    expect(startAutoSync).not.toHaveBeenCalled();
  });

  it('shows the routed page inside the shell, in <main>', async () => {
    const { RouterTestingHarness } = await import('@angular/router/testing');
    TestBed.resetTestingModule();
    setup(true).destroy();
    const harness = await RouterTestingHarness.create('/home/inventory');
    expect(TestBed.inject(Router).url).toBe('/home/inventory');
    expect(harness.routeNativeElement?.querySelector('pp-app-shell main.home-content')?.textContent).toContain('Pantry page');
  });
});

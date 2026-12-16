import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { HomeComponent } from './home.component';
import { SyncService } from '../services/sync.service';
import { AuthService } from '../services/auth.service';
import { NAV_TABS, PHONE_MORE_TABS, PHONE_PRIMARY_TABS, WIDE_TABS } from '../nav-tabs';
import { translocoTesting } from '../../../testing/transloco-testing';

@Component({ standalone: true, template: '' })
class BlankComponent {}

describe('HomeComponent', () => {
  let fixture: ComponentFixture<HomeComponent>;
  let component: HomeComponent;
  let syncSpy: { startAutoSync: ReturnType<typeof vi.fn> };
  let authSpy: { isAuthenticated: ReturnType<typeof vi.fn> };

  async function setup() {
    await TestBed.configureTestingModule({
      imports: [
        HomeComponent,
        MatIconTestingModule,
        translocoTesting(),
      ],
      providers: [
        provideRouter([{ path: 'home/:section', component: BlankComponent }, { path: 'home/:section/:sub', component: BlankComponent }]),
        { provide: SyncService, useValue: syncSpy },
        { provide: AuthService, useValue: authSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HomeComponent);
    component = fixture.componentInstance;
  }

  it('starts auto-sync when the user is authenticated', async () => {
    syncSpy = { startAutoSync: vi.fn() };
    authSpy = { isAuthenticated: vi.fn().mockReturnValue(true) };
    await setup();
    fixture.detectChanges();

    expect(syncSpy.startAutoSync).toHaveBeenCalledWith(5);
  });

  it('does not start auto-sync for an unauthenticated user', async () => {
    syncSpy = { startAutoSync: vi.fn() };
    authSpy = { isAuthenticated: vi.fn().mockReturnValue(false) };
    await setup();
    fixture.detectChanges();

    expect(syncSpy.startAutoSync).not.toHaveBeenCalled();
  });

  it('exposes every configured navigation tab', async () => {
    syncSpy = { startAutoSync: vi.fn() };
    authSpy = { isAuthenticated: vi.fn().mockReturnValue(false) };
    await setup();
    fixture.detectChanges();

    expect(component.tabs).toBe(NAV_TABS);
    expect(fixture.nativeElement.querySelectorAll('nav.rail a').length).toBe(WIDE_TABS.length);
  });

  it('renders the rail before the page content, with the six feature links', async () => {
    syncSpy = { startAutoSync: vi.fn() };
    authSpy = { isAuthenticated: vi.fn().mockReturnValue(false) };
    await setup();
    fixture.detectChanges();

    const rail: HTMLElement = fixture.nativeElement.querySelector('nav.rail');
    const main: HTMLElement = fixture.nativeElement.querySelector('main.home-content');
    // Document order is focus order: the rail comes first, as it does on screen.
    expect(rail.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...rail.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual([
      '/home/inventory', '/home/ingredients', '/home/recipes', '/home/meal-plan', '/home/nutrition', '/home/cart',
    ]);
  });

  it('marks the current section in the rail, also on a nested page', async () => {
    syncSpy = { startAutoSync: vi.fn() };
    authSpy = { isAuthenticated: vi.fn().mockReturnValue(false) };
    await setup();
    await TestBed.inject(Router).navigateByUrl('/home/recipes/meal');
    fixture.detectChanges();
    // RouterLinkActive applies its state in a microtask.
    await fixture.whenStable();
    fixture.detectChanges();

    const current = fixture.nativeElement.querySelectorAll('nav.rail a[aria-current="page"]');
    expect([...current].map((a: Element) => a.getAttribute('href'))).toEqual(['/home/recipes']);
  });

  it('splits the phone navigation into the four chosen tabs and More', () => {
    expect(PHONE_PRIMARY_TABS.map(t => t.route)).toEqual(['inventory', 'recipes', 'meal-plan', 'cart']);
    expect(PHONE_MORE_TABS.map(t => t.route)).toEqual(['ingredients', 'nutrition', 'settings', 'profile']);
    expect(WIDE_TABS.map(t => t.route)).toEqual(['inventory', 'ingredients', 'recipes', 'meal-plan', 'nutrition', 'cart']);
  });

  it('renders the phone bar with four links and a More button', async () => {
    syncSpy = { startAutoSync: vi.fn() };
    authSpy = { isAuthenticated: vi.fn().mockReturnValue(false) };
    await setup();
    fixture.detectChanges();

    const phoneNav: HTMLElement = fixture.nativeElement.querySelector('nav.phone-nav');
    expect([...phoneNav.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual([
      '/home/inventory', '/home/recipes', '/home/meal-plan', '/home/cart',
    ]);
    expect(phoneNav.querySelectorAll('button').length).toBe(1);
  });

  it('marks More as active only on screens that live under it', async () => {
    syncSpy = { startAutoSync: vi.fn() };
    authSpy = { isAuthenticated: vi.fn().mockReturnValue(false) };
    await setup();
    const router = TestBed.inject(Router);

    for (const [url, expected] of [
      ['/home/nutrition', true],
      ['/home/profile', true],
      ['/home/settings', true],
      ['/home/recipes/meal', false],
      ['/home/inventory', false],
    ] as const) {
      await router.navigateByUrl(url);
      fixture.detectChanges();
      expect(component.moreActive()).toBe(expected);
    }
  });

  it('flags the document while the shell is shown, so the FABs and toasts clear the bar', async () => {
    syncSpy = { startAutoSync: vi.fn() };
    authSpy = { isAuthenticated: vi.fn().mockReturnValue(false) };
    await setup();
    fixture.detectChanges();
    expect(document.documentElement.classList.contains('has-bottom-nav')).toBe(true);

    fixture.destroy();
    expect(document.documentElement.classList.contains('has-bottom-nav')).toBe(false);
  });
});

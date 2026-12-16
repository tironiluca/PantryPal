import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, TitleStrategy } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { TranslocoTitleStrategy } from './transloco-title.strategy';
import { translocoTesting } from '../../../testing/transloco-testing';

@Component({ standalone: true, template: '' })
class BlankComponent {}

describe('TranslocoTitleStrategy', () => {
  let router: Router;
  let title: Title;
  let transloco: TranslocoService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([
          { path: 'login', component: BlankComponent, title: 'titles.signIn' },
          { path: 'home', component: BlankComponent },
        ]),
        { provide: TitleStrategy, useClass: TranslocoTitleStrategy },
      ],
    });
    router = TestBed.inject(Router);
    title = TestBed.inject(Title);
    transloco = TestBed.inject(TranslocoService);
  });

  it('translates the route title key and adds the app name', async () => {
    await router.navigateByUrl('/login');
    expect(title.getTitle()).toBe('Sign In - PantryPal');
  });

  it('follows a language change without a navigation', async () => {
    await router.navigateByUrl('/login');
    transloco.setActiveLang('it');
    expect(title.getTitle()).toBe('Accedi - PantryPal');
  });

  it('goes back to the app name on a route without a title', async () => {
    await router.navigateByUrl('/login');
    await router.navigateByUrl('/home');
    expect(title.getTitle()).toBe('PantryPal');
  });
});

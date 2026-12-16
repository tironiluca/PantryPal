import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { BehaviorSubject, of, switchMap } from 'rxjs';

export const APP_TITLE = 'PantryPal';

/**
 * Route `title`s are Transloco keys (U7): "Sign In - PantryPal" in English,
 * "Accedi - PantryPal" in Italian. The title follows a language change, waits
 * for the translation file to load, and goes back to "PantryPal" on a route
 * without a title instead of keeping the previous page's.
 */
@Injectable({ providedIn: 'root' })
export class TranslocoTitleStrategy extends TitleStrategy {
  private title = inject(Title);
  private transloco = inject(TranslocoService);
  private key$ = new BehaviorSubject<string | undefined>(undefined);

  constructor() {
    super();
    // A root service lives as long as the app, so this never needs tearing down.
    this.key$
      .pipe(switchMap(key => (key ? this.transloco.selectTranslate<string>(key) : of(null))))
      .subscribe(text => this.title.setTitle(text ? `${text} - ${APP_TITLE}` : APP_TITLE));
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.key$.next(this.buildTitle(snapshot));
  }
}

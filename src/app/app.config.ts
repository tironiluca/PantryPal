// app.config.ts
import { ApplicationConfig, APP_INITIALIZER, inject, isDevMode } from '@angular/core';
import { provideRouter, TitleStrategy, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideServiceWorker } from '@angular/service-worker';
import { provideTransloco, TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { firstValueFrom, timeout } from 'rxjs';
import { MAT_DIALOG_DEFAULT_OPTIONS, MatDialogConfig } from '@angular/material/dialog';
import { TranslocoHttpLoader } from './transloco-loader';
import { SharedReceiptInboxService } from './core/services/shared-receipt-inbox.service';
import { DbService } from './core/services/db.service';
import { NotificationsService } from './core/services/notifications.service';
import { LanguageService } from './core/services/language.service';
import { provideLocaleDateAdapter } from './core/services/locale-date-adapter';
import { TranslocoTitleStrategy } from './core/services/transloco-title.strategy';

function initAppFactory() {
  const db = inject(DbService);
  const sharedReceipt = inject(SharedReceiptInboxService);
  const notif = inject(NotificationsService);
  const lang = inject(LanguageService);
  const transloco = inject(TranslocoService);
  return async () => {
    sharedReceipt.captureNavigation();
    await db.init();
    lang.init();
    // Load the active language before the app starts (U7). Startup work such as
    // the sign-in data migration shows toasts straight away; without this they
    // read as raw keys ("sync.migrated.other"). A slow or failed load must not
    // block the app: the error handler and toasts have English fallbacks.
    try {
      await firstValueFrom(transloco.load(transloco.getActiveLang()).pipe(timeout(5000)));
    } catch (error) {
      console.error('Translations did not load at startup', error);
    }
    try {
      await notif.requestPermission();
      await notif.checkAndNotify();
    } catch {}
    notif.startPolling();
  };
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(withFetch()),
    provideRouter(routes, withInMemoryScrolling({ anchorScrolling: 'enabled' })),
    // Route titles are translation keys (U7).
    { provide: TitleStrategy, useClass: TranslocoTitleStrategy },
    provideAnimations(),
    provideServiceWorker('share-target-sw.js', { enabled: !isDevMode() }),
    provideTransloco({
      config: {
        availableLangs: ['en', 'it'],
        defaultLang: 'en',
        reRenderOnLangChange: true,
        prodMode: !isDevMode(),
      },
      loader: TranslocoHttpLoader,
    }),
    { provide: APP_INITIALIZER, multi: true, useFactory: initAppFactory },
    // One date adapter for every datepicker, following the app language (U5).
    // Components must not import MatNativeDateModule: it would give them their
    // own adapter that never hears about language changes.
    provideLocaleDateAdapter(),
    {
      provide: MAT_DIALOG_DEFAULT_OPTIONS,
      // Start from Material's defaults: MatDialog uses this object *instead of*
      // new MatDialogConfig(), so without the spread every dialog lost
      // role="dialog", aria-modal and the other defaults.
      useValue: {
        ...new MatDialogConfig(),
        panelClass: 'app-dialog',
        autoFocus: 'first-tabbable',
        restoreFocus: true,
      },
    },
  ]
};

import { provideZoneChangeDetection } from '@angular/core';
import 'zone.js';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';
import { injectSpeedInsights } from '@vercel/speed-insights';

bootstrapApplication(AppComponent, {
  ...appConfig,
  providers: [provideZoneChangeDetection(), ...appConfig.providers],
})
  .then(() => {
    // Speed Insights is served by Vercel, not by project Pages under a base path.
    if (new URL(document.baseURI).pathname === '/') {
      injectSpeedInsights();
    }
  })
  .catch(err => console.error(err));

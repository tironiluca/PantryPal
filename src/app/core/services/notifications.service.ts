import { Injectable, inject, effect, signal, untracked } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { DbService } from './db.service';
import { AuthService } from './auth.service';
import { resolveDateLocale } from './locale-date-adapter';
import { daysUntilExpiry, expiryDay } from '../utils/expiry';

@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private db = inject(DbService);
  private auth = inject(AuthService);
  private transloco = inject(TranslocoService);

  private pollHandle: ReturnType<typeof setInterval> | null = null;

  private started = signal(false);

  constructor() {
    // The session is often restored, or the user signs in, after the app has started.
    effect(() => {
      const active = this.started() && this.auth.isAuthenticated();
      untracked(() => (active ? this.startPolling() : this.stopPolling()));
    });
  }

  /**
   * Call once the database is open. Checks then run while somebody is signed in. This does not wait
   * for the browser's permission question: the app must not stay blank until it is answered.
   */
  start(): void {
    this.started.set(true);
  }

  async requestPermission() {
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'granted') return true;
    const res = await Notification.requestPermission();
    return res === 'granted';
  }

  async checkAndNotify() {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const items = this.db.getExpiringInventory();
    for (const it of items) {
      const daysLeft = daysUntilExpiry(it.expiry);
      if (daysLeft <= (it.notifyStartDays ?? 3)) {
        const key = `notified:${it.id}`;
        const last = localStorage.getItem(key);
        const repeatDays = it.notifyRepeatDays ?? 1;
        const should = !last || (Date.now() - +last) > repeatDays * 864e5;
        if (should && 'serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          const date = expiryDay(it.expiry).toLocaleDateString(resolveDateLocale(this.transloco.getActiveLang()));
          // The first visit may get here before the service worker is there: try again next time.
          if (!reg) return;
          const [title, body] =
            daysLeft < 0
              ? ['notifications.expired', 'notifications.expiredOn']
              : ['notifications.expiringSoon', 'notifications.expiresOn'];
          try {
            await reg.showNotification(this.transloco.translate(title), {
              // An item without an ingredient keeps the typed name as its ingredientId.
              body: this.transloco.translate(body, { name: it.name ?? it.ingredientId, date }),
            });
            localStorage.setItem(key, String(Date.now()));
          } catch (error) {
            console.error('Could not show a notification', error);
          }
        }
      }
    }
  }

  private startPolling(intervalMs = 60 * 60 * 1000) {
    if (this.pollHandle !== null) return;
    const check = () =>
      this.checkAndNotify().catch(error => console.error('Could not check for expiring items', error));
    void this.requestPermission().then(check, check);
    this.pollHandle = setInterval(check, intervalMs);
  }

  private stopPolling() {
    if (this.pollHandle !== null) {
      clearInterval(this.pollHandle);
      this.pollHandle = null;
    }
  }
}

import { Injectable, inject, effect } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { DbService } from './db.service';
import { AuthService } from './auth.service';
import { resolveDateLocale } from './locale-date-adapter';
import { expiryDay } from '../utils/expiry';

@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private db = inject(DbService);
  private auth = inject(AuthService);
  private transloco = inject(TranslocoService);

  private pollHandle: ReturnType<typeof setInterval> | null = null;

  constructor() {
    // Automatically stop polling when the user signs out
    effect(() => {
      if (!this.auth.isAuthenticated()) {
        this.stopPolling();
      }
    });
  }

  async requestPermission() {
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'granted') return true;
    const res = await Notification.requestPermission();
    return res === 'granted';
  }

  async checkAndNotify() {
    const items = this.db.getExpiringInventory();
    const today = new Date();
    for (const it of items) {
      const expiry = new Date(it.expiry);
      const start = new Date(expiry); start.setDate(start.getDate() - (it.notifyStartDays ?? 3));
      if (today >= start) {
        const key = `notified:${it.id}`;
        const last = localStorage.getItem(key);
        const repeatDays = it.notifyRepeatDays ?? 1;
        const should = !last || (Date.now() - +last) > repeatDays * 864e5;
        if (should && 'serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          const date = expiryDay(it.expiry).toLocaleDateString(resolveDateLocale(this.transloco.getActiveLang()));
          reg?.showNotification(this.transloco.translate('notifications.expiringSoon'), {
            body: this.transloco.translate('notifications.expiresOn', { name: it.name, date }),
          });
          localStorage.setItem(key, String(Date.now()));
        }
      }
    }
  }

  startPolling(intervalMs = 60 * 60 * 1000) {
    if (this.pollHandle !== null) return;
    this.pollHandle = setInterval(() => {
      void this.checkAndNotify();
    }, intervalMs);
  }

  stopPolling() {
    if (this.pollHandle !== null) {
      clearInterval(this.pollHandle);
      this.pollHandle = null;
    }
  }
}

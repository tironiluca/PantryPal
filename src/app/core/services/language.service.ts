import { Injectable, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { TranslocoService } from '@jsverse/transloco';
import { DbService } from './db.service';
import { AuthService } from './auth.service';

/** The device's language choice; written for every user, signed in or not. */
export const LANGUAGE_KEY = 'pp-language';

@Injectable({ providedIn: 'root' })
export class LanguageService {
  private transloco = inject(TranslocoService);
  private db = inject(DbService);
  private auth = inject(AuthService);
  private document = inject(DOCUMENT);

  currentLang = signal<string>('en');

  readonly availableLanguages = [
    { code: 'en', label: 'English' },
    { code: 'it', label: 'Italiano' },
  ];

  init(): void {
    const saved = this.getSavedLanguage();
    if (saved) this.apply(saved);
  }

  setLanguage(lang: string): void {
    this.apply(lang);
    this.saveLanguage(lang);
  }

  private apply(lang: string): void {
    this.currentLang.set(lang);
    this.transloco.setActiveLang(lang);
    // Screen readers and the browser's own translate offer read this (U7).
    this.document.documentElement.lang = lang;
  }

  private isAvailable(lang: string | null | undefined): lang is string {
    return !!lang && this.availableLanguages.some(l => l.code === lang);
  }

  /** localStorage can throw (blocked site data) or hold a stale value. */
  private storedLanguage(): string | null {
    try {
      const lang = localStorage.getItem(LANGUAGE_KEY);
      return this.isAvailable(lang) ? lang : null;
    } catch {
      return null;
    }
  }

  /**
   * The signed-in user's row in user_settings, else the device's choice in
   * localStorage. The row is written by a debounced database save, so after a
   * quick reload it may not exist yet: falling back keeps the language (U7).
   */
  private getSavedLanguage(): string | null {
    const userId = this.auth.getCurrentUserId();
    if (userId) {
      try {
        const rows = this.db.query<{ language: string }>(
          'SELECT language FROM user_settings WHERE userId = ?',
          [userId]
        );
        if (this.isAvailable(rows[0]?.language)) return rows[0].language;
      } catch {
        // Database not ready: use the device's choice.
      }
    }
    return this.storedLanguage();
  }

  private saveLanguage(lang: string): void {
    try {
      localStorage.setItem(LANGUAGE_KEY, lang);
    } catch {
      // Blocked site data: the database row below still keeps it for a signed-in user.
    }

    const userId = this.auth.getCurrentUserId();
    if (!userId) return;

    try {
      const now = new Date().toISOString();
      const existing = this.db.query<any>(
        'SELECT userId FROM user_settings WHERE userId = ?',
        [userId]
      );

      if (existing.length > 0) {
        this.db.exec(
          'UPDATE user_settings SET language = ?, updatedAt = ? WHERE userId = ?',
          [lang, now, userId]
        );
      } else {
        this.db.exec(
          'INSERT INTO user_settings (userId, language, updatedAt) VALUES (?, ?, ?)',
          [userId, lang, now]
        );
      }
    } catch {
      // DB not ready yet, localStorage fallback is already set
    }
  }
}

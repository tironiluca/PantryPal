import { Injectable, inject } from '@angular/core';
import Tesseract from 'tesseract.js';
import { daysUntilExpiry, toLocalDateString } from '../utils/expiry';
import { LocaleDateAdapter } from './locale-date-adapter';

const LABEL_DATE = /\b(?:(\d{4})-(\d{2})-(\d{2})|(\d{2})[/.-](\d{2})[/.-](\d{4}))\b/;
const MAX_YEARS_AHEAD = 5;

@Injectable({ providedIn: 'root' })
export class OcrService {
  private dateAdapter = inject(LocaleDateAdapter);

  /** Read a receipt locally using the same bilingual OCR as expiry scanning. */
  async extractReceiptText(file: File): Promise<string> {
    const { data } = await Tesseract.recognize(file, 'eng+ita');
    return data.text;
  }

  /** The expiry date printed on a label as `YYYY-MM-DD`, or null when none is found or it is not plausible. */
  async extractExpiry(file: File): Promise<string | null> {
    const { data } = await Tesseract.recognize(file, 'eng+ita');
    const date = this.labelDate(data.text.replace(/\n/g, ' '));
    if (!date) return null;

    const iso = toLocalDateString(date);
    const max = new Date();
    max.setFullYear(max.getFullYear() + MAX_YEARS_AHEAD);
    // Calendar days in local time: a label that expires today is still good.
    if (daysUntilExpiry(iso) < 0 || date > max) return null;
    return iso;
  }

  private labelDate(text: string): Date | null {
    const match = LABEL_DATE.exec(text);
    if (!match) return null;
    if (match[1]) return this.localDate(+match[1], +match[2], +match[3]);

    const [first, second, year] = [+match[4], +match[5], +match[6]];
    return this.isDayFirst(first, second)
      ? this.localDate(year, second, first)
      : this.localDate(year, first, second);
  }

  /**
   * A label is printed for the product's market, not for the app language, so
   * the numbers decide when they can: only a day is over 12. An ambiguous date
   * ("05/12") is read in the order the app's locale writes dates.
   */
  private isDayFirst(first: number, second: number): boolean {
    if (first > 12) return true;
    if (second > 12) return false;
    const order = this.dateAdapter.dateOrder();
    return order.indexOf('day') < order.indexOf('month');
  }

  /** A local-midnight date, or null when the parts do not exist (31/02). */
  private localDate(year: number, month: number, day: number): Date | null {
    const date = new Date(year, month - 1, day);
    return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  }
}

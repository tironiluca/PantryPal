import { daysUntilExpiry, expiryDay, toLocalDateString } from './expiry';

describe('expiry helpers', () => {
  // A fixed local "today" late in the evening, where UTC-based maths goes wrong.
  const today = new Date(2026, 11, 15, 23, 30);

  describe('daysUntilExpiry', () => {
    it('counts calendar days for date-only values', () => {
      expect(daysUntilExpiry('2026-12-15', today)).toBe(0);
      expect(daysUntilExpiry('2026-12-16', today)).toBe(1);
      expect(daysUntilExpiry('2026-12-17', today)).toBe(2);
      expect(daysUntilExpiry('2026-12-14', today)).toBe(-1);
    });

    it('counts across a month and year boundary', () => {
      expect(daysUntilExpiry('2027-01-01', today)).toBe(17);
    });

    it('uses the local calendar day of a full timestamp', () => {
      const tomorrowMorning = new Date(2026, 11, 16, 8, 0).toISOString();
      expect(daysUntilExpiry(tomorrowMorning, today)).toBe(1);
    });

    it('stays a whole number across a daylight-saving change', () => {
      // Spans the late-March change in most of Europe.
      expect(daysUntilExpiry('2027-04-05', new Date(2027, 2, 20, 12))).toBe(16);
    });

    it('defaults to the current day', () => {
      expect(daysUntilExpiry(toLocalDateString(new Date()))).toBe(0);
    });
  });

  describe('expiryDay', () => {
    it('reads YYYY-MM-DD as local midnight, not UTC', () => {
      const day = expiryDay('2026-03-09');
      expect([day.getFullYear(), day.getMonth(), day.getDate(), day.getHours()]).toEqual([2026, 2, 9, 0]);
    });
  });

  describe('toLocalDateString', () => {
    it('formats the local date with zero padding', () => {
      expect(toLocalDateString(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    });
  });
});

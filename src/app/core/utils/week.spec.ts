import { addDays, addMonths, startOfWeek, weekdayOrder } from './week';

describe('week utils', () => {
  it('addDays moves by calendar days across month and year ends', () => {
    expect(addDays(new Date(2026, 11, 30), 3)).toEqual(new Date(2027, 0, 2));
    expect(addDays(new Date(2026, 2, 1), -1)).toEqual(new Date(2026, 1, 28));
  });

  it('addDays keeps midnight across a daylight-saving change', () => {
    const date = addDays(new Date(2026, 2, 28), 2);
    expect([date.getDate(), date.getHours()]).toEqual([30, 0]);
  });

  it('addMonths keeps the day, or stops at the end of a shorter month', () => {
    expect(addMonths(new Date(2026, 11, 22), 1)).toEqual(new Date(2027, 0, 22));
    expect(addMonths(new Date(2026, 0, 22), -1)).toEqual(new Date(2025, 11, 22));
    expect(addMonths(new Date(2027, 0, 31), 1)).toEqual(new Date(2027, 1, 28));
    expect(addMonths(new Date(2028, 0, 31), 1)).toEqual(new Date(2028, 1, 29));
  });

  it('startOfWeek goes back to the first day of the week', () => {
    const wednesday = new Date(2026, 5, 17);
    expect(startOfWeek(wednesday, 0)).toEqual(new Date(2026, 5, 14));
    expect(startOfWeek(wednesday, 1)).toEqual(new Date(2026, 5, 15));
    expect(startOfWeek(wednesday, 6)).toEqual(new Date(2026, 5, 13));
  });

  it('startOfWeek keeps a date that is already the first day', () => {
    expect(startOfWeek(new Date(2026, 5, 15), 1)).toEqual(new Date(2026, 5, 15));
    expect(startOfWeek(new Date(2026, 5, 14), 1)).toEqual(new Date(2026, 5, 8));
  });

  it('weekdayOrder rotates the weekdays to start on the given day', () => {
    expect(weekdayOrder(0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(weekdayOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(weekdayOrder(6)).toEqual([6, 0, 1, 2, 3, 4, 5]);
  });
});

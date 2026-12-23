import { mealTypeAt } from './meal-type';

describe('mealTypeAt', () => {
  it.each([
    [0, 'dinner'],
    [3, 'dinner'],
    [4, 'breakfast'],
    [10, 'breakfast'],
    [11, 'lunch'],
    [14, 'lunch'],
    [15, 'snack'],
    [16, 'snack'],
    [17, 'dinner'],
    [23, 'dinner'],
  ])('at %i:30 suggests %s', (hour, expected) => {
    expect(mealTypeAt(new Date(2026, 0, 5, hour, 30))).toBe(expected);
  });
});

import { timesToCook } from './servings';

describe('timesToCook', () => {
  it('divides the people to feed by what the recipe makes', () => {
    expect(timesToCook(4, 4)).toBe(1);
    expect(timesToCook(3, 4)).toBe(0.75);
    expect(timesToCook(6, 4)).toBe(1.5);
  });

  it.each([null, undefined, 0, -2])('counts a recipe that makes %s as one serving', makes => {
    expect(timesToCook(3, makes)).toBe(3);
  });

  it.each([null, undefined, 0, -2])('counts a meal planned for %s as one person', people => {
    expect(timesToCook(people, 4)).toBe(0.25);
  });
});

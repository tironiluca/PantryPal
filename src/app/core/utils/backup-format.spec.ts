import { BACKUP_TABLES, BackupError, parseBackup } from './backup-format';

const empty = () => Object.fromEntries(BACKUP_TABLES.map(table => [table, [] as unknown[]]));
const file = (tables: object = {}, header: object = {}) =>
  JSON.stringify({ format: 'pantrypal-backup', version: 1, owner: 'u1', exportedAt: '2026-01-01T00:00:00.000Z', tables: { ...empty(), ...tables }, ...header });
const problem = (text: string) => {
  try {
    parseBackup(text);
    return 'accepted';
  } catch (error) {
    return (error as BackupError).problem;
  }
};
const item = (over: object = {}) => file({ inventory: [{ id: 'inv-1', ingredientId: 'ing-1', quantity: 1, unit: 'g', minRestock: 0, ...over }] });

describe('parseBackup', () => {
  it('reads a valid file, and one that lacks a table', () => {
    expect(parseBackup(item()).tables.inventory).toEqual([
      { id: 'inv-1', ingredientId: 'ing-1', quantity: 1, unit: 'g', minRestock: 0, expiry: null, location: null, barcode: null, createdAt: null },
    ]);
    expect(parseBackup(file({ nutrition_logs: undefined })).tables.nutrition_logs).toEqual([]);
  });

  it.each([
    ['text that is not JSON', 'id,name\n1,Milk', 'notABackup'],
    ['another app\'s JSON', '{"name":"package"}', 'notABackup'],
    ['a bare null', 'null', 'notABackup'],
    ['a newer format', file({}, { version: 2 }), 'newerVersion'],
    ['a version that is not a number', file({}, { version: '1' }), 'damaged'],
    ['a missing owner', file({}, { owner: undefined }), 'damaged'],
    ['tables that are a list', file({}, { tables: [] }), 'damaged'],
    ['a table that is not a list', file({ recipes: { id: 'r1' } }), 'damaged'],
    ['a row that is not an object', file({ recipes: ['r1'] }), 'damaged'],
    ['more text than any backup', ' '.repeat(20 * 1024 * 1024 + 1), 'tooLarge'],
  ])('refuses %s', (_, text, expected) => {
    expect(problem(text)).toBe(expected);
  });

  // SQLite would store each of these; the server refuses it, and with it every other change to the table.
  it.each([
    ['text for a number', { quantity: 'abc' }],
    ['a number for text', { unit: 5 }],
    ['an object', { location: { shelf: 1 } }],
    ['a number beyond REAL', { quantity: 1e300 }],
    ['no value where one is required', { quantity: null }],
    ['an empty id', { id: '' }],
    ['a NUL character', { location: 'a\0b' }],
    ['half a surrogate pair', { location: 'a\ud83d' }],
    ['a date that is not one', { expiry: '2026-13-45' }],
    ['text for a date', { expiry: 'next week' }],
  ])('refuses %s', (_, over) => {
    expect(problem(item(over))).toBe('damaged');
  });

  it('refuses an integer beyond 32 bits, a flag that is not 0 or 1, and an unknown meal', () => {
    const plan = (over: object) => file({ meal_plans: [{ id: 'm1', date: '2026-01-01', mealType: 'lunch', ...over }] });
    expect(problem(plan({}))).toBe('accepted');
    expect([problem(plan({ servings: 2 ** 31 })), problem(plan({ completed: 2 })), problem(plan({ mealType: 'brunch' }))]).toEqual(['damaged', 'damaged', 'damaged']);
  });

  it('accepts what an older row may hold: part minutes, an empty date, emoji', () => {
    const { tables } = parseBackup(file({
      recipes: [{ id: 'r1', name: 'Pie 🥧', prepTime: 7.5 }],
      inventory: [{ id: 'i1', ingredientId: 'x', quantity: 0.5, unit: 'g', minRestock: 0, expiry: '' }],
      meal_plans: [{ id: 'm1', date: '2026-01-01', mealType: 'lunch', completed: true }],
    }));
    expect(tables.recipes[0]).toEqual(expect.objectContaining({ name: 'Pie 🥧', prepTime: 8 }));
    expect(tables.inventory[0]['expiry']).toBeNull();
    expect(tables.meal_plans[0]['completed']).toBe(1);
  });

  it('keeps only known tables and columns', () => {
    const backup = parseBackup(file({ sync_log: [{ id: 's1' }], recipes: [{ id: 'r1', name: 'Pie', userId: 'someone', 'name) --': 'x' }] }));
    expect(Object.keys(backup.tables)).toEqual(BACKUP_TABLES);
    expect(backup.tables.recipes[0]).not.toHaveProperty('userId');
    expect(Object.keys(backup.tables.recipes[0])).not.toContain('name) --');
  });
});

import * as fc from 'fast-check';
import {
  BACKUP_FORMAT,
  BACKUP_SHAPE,
  BACKUP_TABLES,
  BACKUP_VERSION,
  BackupError,
  BackupFile,
  backupColumns,
  parseBackup,
} from './backup-format';

// A backup file is untrusted. Whatever is in it, reading it must end in clean rows or a BackupError.
// fast-check prints the failing file and its seed.

/** The rows, or null when the file was refused. Any other error fails the test. */
function read(text: string): BackupFile | null {
  try {
    return parseBackup(text);
  } catch (error) {
    if (error instanceof BackupError) return null;
    throw error;
  }
}

/** What a real column of each kind holds. */
const REAL_VALUES: Record<string, fc.Arbitrary<unknown>> = {
  text: fc.string({ minLength: 1 }),
  meal: fc.constantFrom('breakfast', 'lunch', 'dinner', 'snack'),
  date: fc.constantFrom('2026-02-28', '2026-02-28T10:00:00Z'),
  flag: fc.constantFrom(0, 1, true, false),
  int: fc.integer(),
  real: fc.double({ min: 0, max: 1e6, noNaN: true }),
};

/** Mostly right, so that some rows are accepted, and now and then any JSON at all. */
const cell = (kind: string) =>
  fc.oneof(
    { weight: 60, arbitrary: REAL_VALUES[kind.replace('!', '')] },
    { weight: 1, arbitrary: fc.jsonValue() },
    { weight: 1, arbitrary: fc.string({ unit: 'binary' }) }
  );

const file = fc
  .constantFrom(...BACKUP_TABLES)
  .chain(table => {
    const known = Object.fromEntries(Object.entries(BACKUP_SHAPE[table]).map(([column, kind]) => [column, cell(kind)]));
    const row = fc
      .tuple(fc.record(known), fc.dictionary(fc.string(), fc.jsonValue(), { maxKeys: 2 }))
      .map(([columns, extra]) => ({ ...extra, ...columns }));
    return fc.record({
      format: fc.constant(BACKUP_FORMAT),
      version: fc.constant(BACKUP_VERSION),
      exportedAt: fc.constant('2026-01-01T00:00:00Z'),
      tables: fc.array(row, { maxLength: 2 }).map(rows => ({ [table]: rows })),
    });
  })
  .map(contents => JSON.stringify(contents));

describe('parseBackup, whatever the file holds', () => {
  it('refuses text that is no backup without failing in another way', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ unit: 'binary' }), fc.json()), text => {
        expect(read(text)).toBeNull();
      })
    );
  });

  it('returns only known columns, with values the database can hold', () => {
    fc.assert(
      fc.property(file, text => {
        const tables = read(text)?.tables;
        for (const table of tables ? BACKUP_TABLES : []) {
          for (const row of tables![table]) {
            expect(Object.keys(row)).toEqual(backupColumns(table));
            for (const stored of Object.values(row)) {
              expect(stored === null || typeof stored === 'string' || Number.isFinite(stored)).toBe(true);
              expect(String(stored)).not.toContain('\0');
            }
          }
        }
      }),
      { numRuns: 500 }
    );
  });

  it('reads its own result back unchanged', () => {
    let accepted = 0;
    fc.assert(
      fc.property(file, text => {
        const first = read(text);
        if (!first) return;
        if (BACKUP_TABLES.some(table => first.tables[table].length > 0)) accepted++;
        expect(parseBackup(JSON.stringify(first))).toEqual(first);
      }),
      { numRuns: 500 }
    );
    expect(accepted).toBeGreaterThan(0); // else the generator only makes files that are refused
  });
});

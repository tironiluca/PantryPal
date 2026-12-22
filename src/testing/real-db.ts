import { TestBed } from '@angular/core/testing';
import initSqlJs from 'sql.js/dist/sql-wasm.js';
import { AuthService } from '../app/core/services/auth.service';
import { DbService } from '../app/core/services/db.service';

/**
 * The app's DbService over an empty in-memory SQLite database with the real schema, signed in as
 * `userId`. Only the file write is stubbed. Call it once per test, before other injections.
 */
export async function realDb(userId: string, providers: unknown[] = []): Promise<DbService> {
  const SQL = await initSqlJs({ locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}` });
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [DbService, { provide: AuthService, useValue: { getCurrentUserId: () => userId } }, ...(providers as [])],
  });
  const db = TestBed.inject(DbService);
  const internals = db as unknown as { db: unknown; migrate(): void };
  internals.db = new SQL.Database();
  internals.migrate();
  vi.spyOn(db, 'persist').mockResolvedValue(undefined);
  return db;
}

/** Insert one row, given as an object. */
export function insertRow(db: DbService, table: string, row: Record<string, string | number | null>): void {
  const columns = Object.keys(row);
  db.exec(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`, Object.values(row));
}

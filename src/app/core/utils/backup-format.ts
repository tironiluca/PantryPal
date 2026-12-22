/**
 * The backup file (F5): what it holds, and the check a file must pass before anything in it is used.
 *
 * Every value is checked against the type of its server column. SQLite stores any value in any
 * column, but the server refuses a wrong one, and one refused row stops its whole table from syncing.
 */
export const BACKUP_FORMAT = 'pantrypal-backup';
export const BACKUP_VERSION = 1;
export const BACKUP_MAX_BYTES = 20 * 1024 * 1024;

/** `!`: must have a value. `int` is a 32-bit integer on the server, `flag` is 0 or 1. */
type Kind = 'text' | 'int' | 'real' | 'flag' | 'date' | 'meal';
type Shape = Readonly<Record<string, Kind | `${Kind}!`>>;

/**
 * The tables and columns in a backup, in the order a restore writes them (what a row refers to
 * comes first). Owner and sync columns are left out: a restore sets them itself.
 */
export const BACKUP_SHAPE = {
  ingredient_categories: { id: 'text!', name: 'text', createdAt: 'text' },
  ingredients: {
    id: 'text!', name: 'text!', categoryId: 'text', defaultShelfLifeDays: 'int', notifyStartDays: 'int',
    notifyRepeatDays: 'int', barcode: 'text', nutritionData: 'text', energyKcal: 'real', proteinG: 'real',
    carbsG: 'real', fatG: 'real', fiberG: 'real', sugarG: 'real', sodiumMg: 'real', createdAt: 'text',
  },
  recipes: {
    id: 'text!', name: 'text!', steps: 'text', sourceUrl: 'text', sourceName: 'text', importedAt: 'text',
    imageUrl: 'text', prepTime: 'int', cookTime: 'int', servings: 'int', notes: 'text', createdAt: 'text',
  },
  recipe_ingredients: { recipeId: 'text!', ingredientId: 'text!', quantity: 'real!', unit: 'text!', createdAt: 'text' },
  inventory: {
    id: 'text!', ingredientId: 'text!', quantity: 'real!', unit: 'text!', minRestock: 'real!', expiry: 'date',
    location: 'text', barcode: 'text', createdAt: 'text',
  },
  meal_plans: {
    id: 'text!', date: 'date!', mealType: 'meal!', recipeId: 'text', servings: 'int', notes: 'text',
    completed: 'flag', createdAt: 'text',
  },
  nutrition_goals: {
    dailyKcalGoal: 'real', proteinGoal: 'real', carbsGoal: 'real', fatGoal: 'real', fiberGoal: 'real', sugarGoal: 'real',
    sodiumGoal: 'real', trackFiber: 'flag', trackSugar: 'flag', trackSodium: 'flag', goalType: 'text',
  },
  nutrition_logs: {
    id: 'text!', date: 'date!', recipeId: 'text', mealType: 'text', servings: 'real', totalKcal: 'real', totalProtein: 'real',
    totalCarbs: 'real', totalFat: 'real', totalFiber: 'real', totalSugar: 'real', totalSodium: 'real', notes: 'text',
    createdAt: 'text',
  },
} as const satisfies Record<string, Shape>;

export type BackupTable = keyof typeof BACKUP_SHAPE;
export const BACKUP_TABLES = Object.keys(BACKUP_SHAPE) as BackupTable[];

export type BackupValue = string | number | null;
export type BackupRow = Record<string, BackupValue>;

/** Why a file was refused. The caller has the words for the user. */
export type BackupProblem = 'tooLarge' | 'notABackup' | 'newerVersion' | 'damaged';

export class BackupError extends Error {
  override name = 'BackupError';

  constructor(readonly problem: BackupProblem, detail: string) {
    super(detail);
  }
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  /** Id of the account the backup was made from. */
  owner: string;
  tables: Record<BackupTable, BackupRow[]>;
}

export function backupColumns(table: BackupTable): string[] {
  return Object.keys(BACKUP_SHAPE[table]);
}

/**
 * Read a backup file. The file is untrusted: only known tables and columns are kept, every value
 * must fit its server column, and one bad row refuses the whole file.
 * @throws BackupError
 */
export function parseBackup(text: string): BackupFile {
  if (text.length > BACKUP_MAX_BYTES) throw new BackupError('tooLarge', `${text.length} characters`);

  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BackupError('notABackup', 'Not JSON');
  }
  if (!isRecord(file) || file['format'] !== BACKUP_FORMAT) throw new BackupError('notABackup', 'Unknown format');
  const version = file['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new BackupError('damaged', 'Bad version');
  if (version > BACKUP_VERSION) throw new BackupError('newerVersion', `Version ${version}`);
  const { owner, exportedAt, tables } = file;
  if (typeof owner !== 'string' || typeof exportedAt !== 'string' || !isRecord(tables)) {
    throw new BackupError('damaged', 'Bad header');
  }

  const parsed = {} as BackupFile['tables'];
  for (const table of BACKUP_TABLES) {
    const rows = tables[table] ?? [];
    if (!Array.isArray(rows)) throw new BackupError('damaged', `${table} is not a list`);
    parsed[table] = rows.map((row, index) => parseRow(table, row, index));
  }
  return { format: BACKUP_FORMAT, version, owner, exportedAt, tables: parsed };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseRow(table: BackupTable, row: unknown, index: number): BackupRow {
  if (!isRecord(row)) throw new BackupError('damaged', `${table}[${index}] is not a row`);
  const shape: Shape = BACKUP_SHAPE[table];
  const out: BackupRow = {};
  for (const [column, spec] of Object.entries(shape)) {
    const required = spec.endsWith('!');
    const value = parseValue(row[column], (required ? spec.slice(0, -1) : spec) as Kind);
    if (value === undefined || (required && (value === null || value === ''))) {
      throw new BackupError('damaged', `${table}[${index}].${column} is not valid`);
    }
    out[column] = value;
  }
  return out;
}

const MEALS: readonly unknown[] = ['breakfast', 'lunch', 'dinner', 'snack'];
const MAX_INT = 2 ** 31 - 1;
/** Far above any real quantity, and well inside the server's 4-byte REAL. */
const MAX_REAL = 1e12;
/** NUL and half a surrogate pair: valid in JSON, refused by PostgreSQL. */
const NOT_STORABLE = /\0|\p{Surrogate}/u;

/** The value to store, or undefined when it does not fit. Forgives what an older row may really hold: 1.5 minutes, '' for no date. */
function parseValue(value: unknown, kind: Kind): BackupValue | undefined {
  if (value === null || value === undefined) return null;
  switch (kind) {
    case 'text':
      return typeof value === 'string' && !NOT_STORABLE.test(value) ? value : undefined;
    case 'meal':
      return MEALS.includes(value) ? (value as string) : undefined;
    case 'date': {
      if (value === '') return null;
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/.test(value)) return undefined;
      return Number.isNaN(Date.parse(value)) ? undefined : value;
    }
    case 'flag':
      return value === 1 || value === true ? 1 : value === 0 || value === false ? 0 : undefined;
    case 'int':
      return typeof value === 'number' && Math.abs(value) <= MAX_INT ? Math.round(value) : undefined;
    case 'real':
      return typeof value === 'number' && Math.abs(value) <= MAX_REAL ? value : undefined;
  }
}

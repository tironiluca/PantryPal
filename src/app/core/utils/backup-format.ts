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

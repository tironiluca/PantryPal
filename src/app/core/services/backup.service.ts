import { Injectable, inject } from '@angular/core';
import { DataEventsService } from './data-events.service';
import { DbService, DEMO_INGREDIENT_ID, SAMPLE_PREFIX } from './db.service';
import { plannedMealLogId } from './nutrition.service';
import { SyncService } from './sync.service';
import {
  BACKUP_FORMAT, BACKUP_MAX_BYTES, BACKUP_VERSION, BackupError, BackupFile, BackupRow, BackupTable, backupColumns, parseBackup,
} from '../utils/backup-format';

const LIVE = '(isDeleted IS NULL OR isDeleted = 0)';

/** Rows the app itself adds have the same id in every account, plus the account's own. The file has only the first part. */
const addedByApp = (id: string) => id === DEMO_INGREDIENT_ID || id.startsWith(SAMPLE_PREFIX);

/** Tables whose rows have an id of their own, which other rows refer to or which syncs. */
type IdTable = Exclude<BackupTable, 'recipe_ingredients' | 'nutrition_goals'>;

export interface RestoreResult {
  /** Rows added or brought back, by table. */
  added: Partial<Record<BackupTable, number>>;
  /** Items restored without their barcode, because another item has it now. */
  barcodesDropped: number;
}

/** The cloud could not be read first, so a restore might have overwritten newer data there. */
export class RestoreNeedsSyncError extends Error {
  override name = 'RestoreNeedsSyncError';
}

/** Save the user's data to a JSON file and add it back (F5). See backup-format.ts for what is in it. */
@Injectable({ providedIn: 'root' })
export class BackupService {
  private db = inject(DbService);
  private sync = inject(SyncService);
  private dataEvents = inject(DataEventsService);

  create(): BackupFile {
    const userId = this.db.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    // Not queryByUser(): it also returns the rows of the user's housemates.
    const rows = (table: BackupTable, where: string, params: string[] = [userId]) =>
      this.db.query<BackupRow>(`SELECT ${backupColumns(table).join(', ')} FROM ${table} WHERE ${where}`, params)
        .map(row => withoutAccount(row));
    const withoutAccount = (row: BackupRow): BackupRow => {
      const result = { ...row };
      for (const column of ['id', 'ingredientId', 'recipeId']) {
        const id = result[column];
        if (typeof id !== 'string' || !id.endsWith(`-${userId}`)) continue;
        const shared = id.slice(0, -userId.length - 1);
        if (addedByApp(shared)) result[column] = shared;
      }
      return result;
    };
    const ownRecipes = `SELECT id FROM recipes WHERE userId = ? AND ${LIVE}`;

    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      tables: {
        ingredient_categories: rows('ingredient_categories', `userId = ? AND ${LIVE}`),
        // An item or recipe of the user's can use a housemate's ingredient. Without it, it would have no name.
        ingredients: rows(
          'ingredients',
          `${LIVE} AND (userId = ?
            OR id IN (SELECT ingredientId FROM inventory WHERE userId = ? AND ${LIVE})
            OR id IN (SELECT ingredientId FROM recipe_ingredients WHERE ${LIVE} AND recipeId IN (${ownRecipes})))`,
          [userId, userId, userId]
        ),
        recipes: rows('recipes', `userId = ? AND ${LIVE}`),
        recipe_ingredients: rows('recipe_ingredients', `${LIVE} AND recipeId IN (${ownRecipes})`),
        inventory: rows('inventory', `userId = ? AND ${LIVE}`),
        meal_plans: rows('meal_plans', `userId = ? AND ${LIVE}`),
        nutrition_goals: rows('nutrition_goals', 'userId = ?'),
        nutrition_logs: rows('nutrition_logs', 'userId = ?'),
      },
    };
  }

  /** Save a backup as a file on this device. */
  download(): void {
    const backup = this.create();
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `pantrypal-backup-${backup.exportedAt.slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Not at once: Safari reads the file after the click has returned.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  /**
   * Add back what is in the file and missing here, including what was deleted since. Nothing the
   * user has now is changed or removed, so restoring twice adds nothing the second time.
   * @throws BackupError when the file is refused, RestoreNeedsSyncError when the cloud cannot be read
   */
  async restore(file: Blob): Promise<RestoreResult> {
    if (file.size > BACKUP_MAX_BYTES) throw new BackupError('tooLarge', `${file.size} bytes`);
    const backup = parseBackup(await file.text());
    const userId = this.db.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    // A sync pushes before it pulls. On a device that is behind, a row that looks missing may only
    // not have arrived yet, and pushing the old copy would overwrite the newer one.
    await this.bringUpToDate();
    const freshIds = await this.freshIds(backup, userId);
    if (this.db.getCurrentUserId() !== userId) throw new Error('The account changed during the restore');

    // From here on synchronous: nothing else can write between the checks and the inserts.
    const result = this.db.transaction(() => this.write(backup, userId, freshIds));
    const changed = Object.keys(result.added) as BackupTable[];
    changed.forEach(table => this.dataEvents.emit(table, 'sync'));
    if (changed.length > 0) void this.sync.syncNow();
    return result;
  }

  private async bringUpToDate(): Promise<void> {
    // A sync that is already running makes syncNow() return at once.
    for (let waited = 0; this.sync.isSyncing() && waited < 60_000; waited += 200) {
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    const { success, errors } = await this.sync.syncNow();
    if (!success) throw new RestoreNeedsSyncError(errors.join('; '));
  }

  /**
   * The id a row gets when this device does not have it. After the sync, everything the account
   * owns in the cloud is here, so a missing row may be another account's: from their backup, or a
   * former housemate's ingredient. Server ids are shared by all accounts, and pushing a row under
   * someone else's id is refused together with every other change to its table.
   *
   * The new id is derived from the account and the old id, so restoring the same file again finds
   * the rows it added.
   */
  private async freshIds(backup: BackupFile, userId: string): Promise<Map<string, string>> {
    const ids = new Set(Object.values(backup.tables).flat().map(row => row['id']).filter((id): id is string => typeof id === 'string'));
    const entries = await Promise.all([...ids].map(async id => {
      if (addedByApp(id)) return [id, `${id}-${userId}`] as const;
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${userId}\n${id}`)));
      return [id, `bk-${[...hash.slice(0, 16)].map(byte => byte.toString(16).padStart(2, '0')).join('')}`] as const;
    }));
    return new Map(entries);
  }

  private write(backup: BackupFile, userId: string, freshIds: Map<string, string>): RestoreResult {
    const now = new Date().toISOString();
    const added: RestoreResult['added'] = {};
    let barcodesDropped = 0;
    const count = (table: BackupTable) => { added[table] = (added[table] ?? 0) + 1; };

    /** Where a row of the file belongs: its id here, and whether it has to be written. */
    const place = (table: IdTable, id: string): { id: string; missing: boolean } => {
      const shared = table !== 'nutrition_logs';
      const find = (rowId: string) => this.db.query<{ userId: string | null; isDeleted: number | null }>(
        `SELECT userId, ${shared ? 'isDeleted' : '0 AS isDeleted'} FROM ${table} WHERE id = ?`, [rowId]
      )[0];
      const existing = find(id);
      if (existing?.userId === userId) return { id, missing: !!existing.isDeleted };
      // A housemate's row that this account can see: the user's rows go on using it.
      if (existing && !existing.isDeleted && this.db.queryByUser(table, 'id = ?', [id]).length > 0) return { id, missing: false };
      const fresh = freshIds.get(id)!;
      const restored = find(fresh);
      return { id: fresh, missing: !restored || !!restored.isDeleted };
    };

    /** Insert the row, or replace the deleted one that has its key. */
    const save = (table: BackupTable, row: BackupRow, key: string[]) => {
      const synced = table !== 'nutrition_logs' && table !== 'nutrition_goals';
      const full: Record<string, unknown> = { ...row, userId };
      if (table !== 'nutrition_logs') full['updatedAt'] = now;
      if ('createdAt' in full) full['createdAt'] ??= now;
      // Never synced: the next sync pushes it.
      if (synced) Object.assign(full, { syncedAt: null, isDeleted: 0 });
      const columns = Object.keys(full);
      this.db.exec(
        `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
         ON CONFLICT(${key.join(', ')}) DO UPDATE SET ${columns.map(c => `${c} = excluded.${c}`).join(', ')}${synced ? ', version = version + 1' : ''}`,
        Object.values(full)
      );
      count(table);
    };

    /** Ids of the file's rows that are different here. What is not in it (free text, a housemate's recipe) stays as it is. */
    const renamed: Record<'ingredient_categories' | 'ingredients' | 'recipes', Map<string, string>> = {
      ingredient_categories: new Map(), ingredients: new Map(), recipes: new Map(),
    };
    const ref = (table: keyof typeof renamed, id: BackupRow[string]) => typeof id === 'string' ? renamed[table].get(id) ?? id : id;
    const { tables } = backup;

    for (const row of tables.ingredient_categories) {
      const { id, missing } = place('ingredient_categories', row['id'] as string);
      renamed.ingredient_categories.set(row['id'] as string, id);
      if (missing) save('ingredient_categories', { ...row, id }, ['id']);
    }
    for (const row of tables.ingredients) {
      const { id, missing } = place('ingredients', row['id'] as string);
      renamed.ingredients.set(row['id'] as string, id);
      if (missing) save('ingredients', { ...row, id, categoryId: ref('ingredient_categories', row['categoryId']) }, ['id']);
    }
    // A recipe the user still has keeps its current ingredients: only a restored one gets the file's.
    const restoredRecipes = new Set<string>();
    for (const row of tables.recipes) {
      const { id, missing } = place('recipes', row['id'] as string);
      renamed.recipes.set(row['id'] as string, id);
      if (!missing) continue;
      restoredRecipes.add(id);
      save('recipes', { ...row, id }, ['id']);
    }
    for (const row of tables.recipe_ingredients) {
      const recipeId = ref('recipes', row['recipeId']) as string;
      if (!restoredRecipes.has(recipeId)) continue;
      save('recipe_ingredients', { ...row, recipeId, ingredientId: ref('ingredients', row['ingredientId']) }, ['recipeId', 'ingredientId']);
    }
    for (const row of tables.inventory) {
      const { id, missing } = place('inventory', row['id'] as string);
      if (!missing) continue;
      // One live item per barcode: the item the user has now keeps it.
      const taken = !!row['barcode'] && this.db.query(
        `SELECT id FROM inventory WHERE userId = ? AND barcode = ? AND id != ? AND ${LIVE}`, [userId, row['barcode'], id]
      ).length > 0;
      if (taken) barcodesDropped++;
      save('inventory', { ...row, id, ingredientId: ref('ingredients', row['ingredientId']), barcode: taken ? null : row['barcode'] }, ['id']);
    }
    /** The entry of a planned meal has an id made from the meal's, so it follows the meal's id here. */
    const plannedLogs = new Map<string, string>();
    for (const row of tables.meal_plans) {
      const { id, missing } = place('meal_plans', row['id'] as string);
      plannedLogs.set(plannedMealLogId(row['id'] as string), plannedMealLogId(id));
      if (missing) save('meal_plans', { ...row, id, recipeId: ref('recipes', row['recipeId']) }, ['id']);
    }
    for (const row of tables.nutrition_logs) {
      const placed = place('nutrition_logs', row['id'] as string);
      if (!placed.missing) continue;
      const id = plannedLogs.get(row['id'] as string) ?? placed.id;
      if (this.db.query('SELECT id FROM nutrition_logs WHERE id = ?', [id]).length === 0) save('nutrition_logs', { ...row, id, recipeId: ref('recipes', row['recipeId']) }, ['id']);
    }
    const [goals] = tables.nutrition_goals;
    if (goals && this.db.query('SELECT userId FROM nutrition_goals WHERE userId = ?', [userId]).length === 0) {
      save('nutrition_goals', goals, ['userId']);
    }
    return { added, barcodesDropped };
  }
}

import { Injectable, inject } from '@angular/core';
import { DbService } from './db.service';
import { BACKUP_FORMAT, BACKUP_VERSION, BackupFile, BackupRow, BackupTable, backupColumns } from '../utils/backup-format';

const LIVE = '(isDeleted IS NULL OR isDeleted = 0)';

/** Download the user's data as a JSON file (F5). See backup-format.ts for what is in it. */
@Injectable({ providedIn: 'root' })
export class BackupService {
  private db = inject(DbService);

  create(): BackupFile {
    const userId = this.db.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    // Not queryByUser(): it also returns the rows of the user's housemates.
    const rows = (table: BackupTable, where: string, params: string[] = [userId]) =>
      this.db.query<BackupRow>(`SELECT ${backupColumns(table).join(', ')} FROM ${table} WHERE ${where}`, params);
    const ownRecipes = `SELECT id FROM recipes WHERE userId = ? AND ${LIVE}`;

    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      owner: userId,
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
}

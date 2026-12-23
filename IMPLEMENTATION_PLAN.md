# PantryPal - Implementation Plan

Rewritten 2026-11-17 after a full repository review; status updated the same day after the first implementation pass (see **Status**). A UX review was added on 2026-11-18 (Part 5). This replaces the previous backlog. The plan is in five parts:

1. what is broken now;
2. what is still missing from the original plan;
3. what is worth adding to the architecture;
4. what is worth adding to the features;
5. the UX review and the UX refactor.

Test ownership is tracked in [TEST_MATRIX.md](TEST_MATRIX.md).

## How To Read This Plan

Every finding carries an evidence tag:

- **[Verified]** - confirmed from code, CI logs, or the production deployment.
- **[Inferred - confirm live]** - follows from the checked-in SQL or code but has not been run against the live Supabase project, because this environment cannot reach it. Confirm each one before fixing.
- **[External]** - needs a dashboard, account, or product decision outside the repository.

Every work item says where it can be done:

- **Local** - code-only and testable in the repository.
- **Needs Supabase** - needs access to the Supabase project, either the dashboard or SQL.

## Snapshot

PantryPal is an Angular 22 standalone PWA. It stores data locally in SQLite (sql.js) with OPFS or IndexedDB persistence, and uses Supabase for authentication, cloud sync, and household sharing. It is deployed on Vercel from `main`.

Feature breadth is good. Inventory, ingredients, recipes with import, meal planning, cart, nutrition, voice, barcode/OCR, image recognition, export, i18n (en/it), and PWA support all exist. Unit coverage is wide: 745 tests, about 77% statements, run locally.

The weak points are everything that touches the server: sign-in, sync, sharing, account lifecycle, and the CI gate. These need to be made correct before more features are added.

| Area | State at review | State now |
| --- | --- | --- |
| Production sign-in | **Down** - all methods fail on the production site | Still reported down; needs the dashboard checks in B2. Diagnostics and a smoke check are in place |
| CI | **Has never run a test** - all 12 runs failed within about 15 seconds | Green on every push: lint, unit tests with coverage gate, build, Playwright, SQL/RLS tests |
| Cloud sync | Works on the happy path; several silent data-loss paths | Minimum fixes shipped and tested (B3) |
| Household sharing | Likely non-functional end to end | Fixed in code; migration 004 **applied to production 2026-11-18** |
| Password reset | Broken - the email link has no route | Reset page shipped; needs the redirect URL allowlisted |
| Delete account | Reports success but deletes nothing | Fixed via `delete_my_account()`; migration 004 **applied to production 2026-11-18** |
| Local features | Broadly complete; covered by unit specs | Three more data bugs found and fixed with real-SQLite tests (see Status) |
| UX | Not reviewed | Reviewed 2026-11-18 (Part 5): phone navigation is hidden, Meal of the Day is unreachable (B10), several dead-end and untranslated screens. The palette mixed four colour sources and failed contrast in the light theme; replaced by a VS Code-style dark palette (U9, done). The rest of the refactor is planned, not started |

## Status (2026-11-18, after the first implementation pass and migration 004)

### Needs the project owner

These cannot be done from the repository. Until they are, the related features stay broken in production.

1. **Restore sign-in (B2).** **[2026-12-15]** sign-in failed again while the project was paused (status `INACTIVE`, the free-tier idle pause). It was restored at the owner's request and reports `ACTIVE_HEALTHY`. A sign-in after the restore is not yet confirmed. Vercel's `SUPABASE_URL`/`SUPABASE_ANON_KEY` were last edited on 2026-11-06, before the 2026-11-18 bundle check. Item 3 below would have flagged the pause within six hours. **[Verified 2026-11-18]** project `yszsmwuremvxajibydem` is not paused (status `ACTIVE_HEALTHY`). Still check that Vercel's `SUPABASE_URL`/`SUPABASE_ANON_KEY` belong to it. Then check URL Configuration: Site URL, and `https://pantry-vibe-pal.vercel.app/**` in Redirect URLs, which also covers the new `/auth/reset-password` page. Then check the Google and GitHub providers. The browser console now logs the raw Supabase error (`Supabase auth error {name, status, code}`).
2. ~~**Apply migration 004**~~ **Done 2026-11-18.** Run by the owner in the SQL editor and verified live: all 14 functions, the 4 household policies, member-read policies on 6 tables, `set_server_updated_at` triggers on 8 synced tables and the `recipe_ingredients` timestamp columns are present; the old `Household shared …` policies are gone; the functions are executable by `authenticated` and not by `anon`. Never run 003 against this project.
3. **Add repository secrets `PROD_SUPABASE_URL` and `PROD_SUPABASE_ANON_KEY`** to enable the scheduled auth smoke check. Until then it passes by skipping. CI never reads these.
4. **Deploy the recipe fetcher** (optional): `supabase functions deploy recipe-proxy`. Until then, recipe import keeps using third-party proxies.
5. **Before the next schema change:** share a schema dump of the live project (`supabase db dump --schema public`). **[Verified 2026-11-18]** the live schema matched migrations 001-003 (TEXT user ids on data tables, UUID on `users`) before 004, and all data tables were empty; a full dump is still wanted for types and policy details. A2 (`household_id`), nutrition sync and version-checked upserts change the sync payload, so they wait for it.

### Item status

| Item | Status | Evidence |
| --- | --- | --- |
| B1 CI | **Done, verified** | CI green on every push since `251a4f4`; Vercel installs with `npm ci` |
| B2 Sign-in | Repository part done; outage **open** | Raw error logging, unreachable-service message, `auth-smoke.yml`. `/auth/callback` was deliberately not added while the outage is undiagnosed |
| B3 Sync | **Minimum fixes done, verified** in unit and real-SQLite tests | Soft deletes, per-row dirty tracking, per-table server cursors, paging, batched apply, partial failure reported, sync on sign-in. Upgrading devices resume from their last sync, so rows hard-deleted earlier are not pulled back; a brand-new device still receives them (they were never deleted on the server). Clock skew is fixed by 004's server `updated_at` trigger, live since 2026-11-18. Not run against the live project |
| B4 Password reset | **Done**; link handoff not verified live | Page and e2e use a stored session, not a real recovery link |
| B5 Households | **Done**; 004 applied 2026-11-18 | 39 SQL checks pass on three schema variants; old policies reproduced as "infinite recursion detected". Invitations are matched on the caller's **confirmed** email, so they depend on email confirmation being enabled for email/password sign-ups |
| B6 Delete account | **Done**; 004 applied 2026-11-18 | `DELETE FROM auth.users` inside `delete_my_account()` is untested against the live role's privileges |
| B7 Storage fallback | **Done, verified** | Data stays readable when saving fails; a blocking alert when SQLite cannot start |
| B8 Schema source | **Done** | Migrations are the only schema; 001 no longer drops tables; 003 marked superseded |
| B9 Hygiene | **Mostly done** | Logs untracked, README rewritten, ESLint added. Service messages are still English-only |
| A1 Sync redesign | Partly done (B3, server timestamps in 004) | Open screens refresh after a pull (2026-12-16). Version-checked upserts and nutrition sync wait for the live schema |
| A2 Household ownership | Read-only sharing done locally | Members' rows (including recipe ingredients) are visible and read-only; a new member's existing rows are back-filled. Shared editing needs `household_id`, which waits for the live schema |
| A3 Supabase as code | Partly done | Migration tests in CI with an auth shim. Generated types and a local Supabase stack need the live schema |
| A4 Edge Functions | `recipe-proxy` written, **not deployed** | `delete-account` is not needed (it is a database function); `send-invitation` is not started |
| A5 Pipeline | Lint, lockfile and Dependabot done | Staging project and PR flow need the owner |
| A6 Client structure | Coalesced, serialized writes done | Splitting `DbService` is deferred: specs reach into its internals |
| A7 Headers | **Done**; CSP report-only | The policy has no report endpoint, so violations appear only in each browser's console. Enforcing it needs a manual pass over OCR, image recognition and recipe import (or a `report-to` endpoint) first |
| B10 Meal of the Day link | **Done 2026-12-15** | Link fixed. An e2e test clicks the button and asserts the URL: it fails on the old link and passes on the fix |
| U9 Palette and tokens | **Done 2026-11-18** | VS Code-style dark theme, dark by default. `npm run lint` now runs `scripts/check-theme.mjs` (no raw colours, no `light-dark()`, defined variables only, 70 contrast pairs, bar colours in sync). Checked locally with lint, unit tests, build and Playwright, plus a screen-by-screen pass in both themes; CI has not run on it yet. The screens not rendered are listed in U9 |
| U1 Phone navigation | **Phone bar done 2026-12-15; rail done 2026-12-16** | Owner chose Pantry-first. The bar, More menu, Profile under `/home` and the wordmark link are done, with an e2e test at 390 px. From 600 px a navigation rail on the left replaces the bottom bar, with e2e tests at 599/600 px, 1280 px and 844×390 and a no-sideways-scroll sweep. The toolbar has the only theme control (2026-12-22) |
| U2 Dead ends | **Done 2026-12-15** | Shared `pp-empty-state` with actions on every list screen. Profile has an error state. Cart tells "pantry empty" apart from "nothing to buy". Dialogs have `role="dialog"` again |
| U3 Status and feedback | **Done 2026-12-15** | Background sync is quiet. Error toasts say what failed without raw server text. The sync badge updates, and the button is labelled. Toasts clear the bar, and the FABs move up for them |
| U4 Phone list screens | **Done 2026-12-15** | Page header, filter bar and FAB menu are shared. At 390 px the controls above the list went from 555 to 139 px, and the FAB never covers a card action. Desktop is unchanged |
| U5 Sheets and forms | **Done 2026-12-15** | No sheet clips its first label. One Escape closes an untouched add-item sheet. Every datepicker follows the app language (Italian: dd/mm/yyyy, Monday first) and reads typed dates in that order. The add-item expiry uses it. Scanned expiry dates are read in the right order (2026-12-22) |
| U6 Meal-plan calendar on phones | **Done 2026-12-15** | Phones open on a new week view with every day listed. Day and month names follow the app language, and the week starts where the locale starts it (Monday for Italian). Every toolbar control is labelled. The weekly shopping list's "this week" follows the same week start |
| U7 Copy and i18n | **Done 2026-12-16** | An Italian session shows no English on any `/home` screen, the account menu, the toasts or the page titles. `npm run lint` (CI) fails on new literal UI text, a key missing from either language, mismatched `{{ params }}` or an unknown key. Plurals, unit labels, plain reminder copy, and the language survives a quick reload |
| U8 Accessibility | **Done 2026-12-16** | axe reports no serious or critical issue on any `/home` screen or edit dialog, in both themes, on Desktop Chrome and a new `mobile` (Pixel 7) Playwright project, with seeded data. Cards, meal slots and cart items are reachable with Tab and work with Enter or Space. The template lint rules for clickable elements are errors again. The month grid works by keyboard, every screen has one `h1`, and the signed-out screens are scanned (2026-12-22). A manual screen-reader pass (F9) remains |
| U0 Shared primitives | **Done 2026-12-22** | Page header, empty state, filter bar and FAB menu are shared (U2, U4). The tests are in place: the `mobile` project and the axe gate (U8), and the navigation e2e (U1, URLs and the current tab). The bar and the rail live in `AppShellComponent`; `HomeComponent` keeps the routed page and the background sync |

### Bugs found and fixed during the pass (not in the original review)

- **Items created while signed in were invisible and never synced.** `createInventoryItem()`/`createIngredient()` inserted rows without a `userId`.
- **Nutrition reads failed on a real database.** `queryByUser()` filtered on `isDeleted`, which the nutrition tables lack. Introduced in `2ae7cd9`; mocked specs hid it.
- **Recipe import dropped steps** grouped in schema.org `HowToSection` blocks.
- **Projects created from the old setup guide lacked synced columns** (`ingredients.barcode`, `sugar_g`; `recipe_ingredients.created_at`, `updated_at`), so every push of those tables would fail. Migration 004 adds them.
- **`updateMeal()` could never report "not found"**, because it treated a row as an array.
- **Pulled recipe ingredients were unreadable on other devices.** The server table has no owner column, so they arrived ownerless and owner-scoped reads hid them. Found in review of this pass's own sync changes and fixed.

Rows already stored on devices without a `userId` (from the first bug) stay as guest data. Adopting them automatically could take another person's guest data on a shared device, so it is left as a decision for the owner.

## Part 1 - Broken Now

Ordered by priority. Fix B1 first, because until CI runs, no other fix is verified by the gate.

### B1. CI has never executed tests - P0, Local + [External] secrets

**Status: Done.**

**[Verified]** All 12 runs of `.github/workflows/ci.yml` on `main` failed within 10-16 seconds. The latest is run 42667749268 on `main@39102e9`, and its job log was inspected. It failed in the "Set up Node.js" step with:

> Dependencies lock file is not found ... Supported file patterns: package-lock.json, npm-shrinkwrap.json, yarn.lock

`/package-lock.json` is listed in `.gitignore:17`, yet the workflow uses `cache: npm` and `npm ci`, and both require a lockfile. The same log shows `SUPABASE_URL` and `SUPABASE_ANON_KEY` as empty. So after the lockfile is fixed, `prebuild` (`scripts/generate-environments.mjs`) would fail next.

The previous plan claimed that "CI runs unit tests, coverage, production build, and Playwright" and that the 70% gate is "enforced in CI". Neither holds. Only the latest log was inspected, but every run's 10-16 second duration is consistent with the same setup failure, since the lockfile has never been committed.

The missing lockfile also explains the earlier `idb` build break. Vercel resolves dependencies fresh on every deploy.

**Fix:**
1. Remove `/package-lock.json` from `.gitignore` and commit the lockfile.
2. Add the two repository secrets [External]. Alternatively, let CI build with placeholder values: the build does not need real credentials, and only the Vercel deploy does.
3. Drop the separate `npm test` step. `test:coverage` already runs the suite.
4. Move `actions/*` to their Node 24 releases; the current versions log a deprecation warning.

**Acceptance:** a green CI run on `main` that executes unit tests, the coverage gate, the build, and Playwright.

### B2. Production sign-in is down - P0, [External] first, then Local

**Status: Repository hardening done; the outage needs the dashboard checks below.**

**[Reported by the owner, not reproduced here]** On https://pantry-vibe-pal.vercel.app/auth/login, email/password, Google, and GitHub all fail. This environment cannot reach Supabase.

**[Verified]** The deployment itself is healthy:
- deployment `dpl_4vM263SQ9DqF5XHHKLaJ5WB92Zg6` is READY;
- the bundle carries real values for project `yszsmwuremvxajibydem`;
- no CSP or Vercel header blocks requests to Supabase;
- the client code paths are correct.

The client-side profile check in `AuthService.ensureUserProfile()` (`auth.service.ts:284`) swallows its own errors, so a missing `users` table cannot break sign-in through that path. Neither checked-in schema defines a trigger on `auth.users`. A server-side trigger added outside the repository could still break sign-up and first OAuth sign-in; check for one in the dashboard.

All three methods fail together, which points at the Supabase project. Check these in order [External]:

1. Is project `yszsmwuremvxajibydem` paused or deleted, or is its publishable key disabled? Free-tier projects pause when idle.
2. Do Vercel's production `SUPABASE_URL`/`SUPABASE_ANON_KEY` point at the project that holds the users, after the 2026-08-27 key rotation?
3. In Authentication → URL Configuration:
   - Site URL is `https://pantry-vibe-pal.vercel.app`.
   - The redirect allowlist contains `https://pantry-vibe-pal.vercel.app/**`.
4. Google and GitHub are enabled. Each provider app's callback is `https://yszsmwuremvxajibydem.supabase.co/auth/v1/callback`.
5. If only email/password still fails, check whether the error is "Invalid login credentials" or "Email not confirmed".

Repository hardening (Local):
- Log the raw Supabase error status and code next to the mapped message in `getAuthErrorMessage()` (`auth.service.ts:330`).
- Return OAuth to a dedicated `/auth/callback` route that waits for the session, instead of `/home` (`auth.service.ts:185`).
- Add a scheduled smoke check that calls `GET /auth/v1/settings` with the production key and fails when the project is paused or the key is rejected.

**Acceptance:**
- All three methods sign in on production and land on `/home`.
- Sign-out returns to `/auth/login`.
- The smoke check passes.

### B3. Sync can silently lose or resurrect data - P0, Local + Needs Supabase

**Status: Minimum fixes done; see Status. Remaining items 6-8 are covered by A1/A2.**

All findings below are **[Verified]** in `sync.service.ts` and `db.service.ts`:

1. **Hard deletes never reach the server.**
   - Recipe, inventory, and ingredient lists call `db.hardDelete()`: `recipe-list.component.ts:154`, `inventory-list.component.ts:308`, `ingredient-list.component.ts:204`.
   - Sync only propagates `isDeleted = 1` tombstones (`db.service.ts:1023`).
   - The deleted row therefore stays in Supabase and comes back on every other device and on a fresh install.
   - Only `meal_plans` uses `softDelete()`.
2. **One global cursor on client clocks.**
   - `getChangedRecords()` selects rows by `updatedAt > <global cursor>` rather than by `updatedAt > syncedAt` (`db.service.ts:1023`). After one failed push, a later successful push of another table moves the cursor past rows that were never uploaded, so those rows are never pushed.
   - `lastSyncTime` is `MAX(syncedAt)` across five tables (`db.service.ts:1162`).
   - The push stamps `updated_at` with the device clock (`sync.service.ts:185`), into a `TEXT` column.
   - Remote rows are pulled with `gt('updated_at', lastSyncTime)` (`sync.service.ts:290`).
   - A device whose clock runs behind, or a household member's push stamped earlier than our cursor, is skipped permanently.
3. **A failed table still advances the cursor.**
   - Per-table errors are collected, but `syncNow()` still sets status `success` (`sync.service.ts:112`).
   - The next push moves `MAX(syncedAt)` forward, so the failed table's remote changes are never pulled.
4. **No pagination.** The pull is a single `select('*')`. Supabase caps responses (1000 rows by default), so large tables are truncated without an error.
5. **Conflict detection is unreachable.**
   - The push runs before the pull (`sync.service.ts:98-103`) and upserts with no version check, so local always overwrites remote.
   - By the time the pull compares versions, the remote row is our own write.
   - `SyncConflictDialog` is never opened anywhere.
6. **Pulled household rows are never shown.** The pull inserts other members' rows with their `userId`, but every local read is scoped to `userId = ?` (`db.service.ts:991`).
7. **Edits to shared rows are never pushed.** `getChangedRecords()` selects only `userId = <me>`.
8. **Nutrition data is not synced.** `nutrition_logs` and `nutrition_goals` exist in Supabase (`001_initial_schema.sql:174,203`) but are not in `SYNC_TABLES`.
9. **Sync timing.**
   - Auto-sync starts from `HomeComponent.ngOnInit`, and its first run is 5 minutes later.
   - The only immediate sync on sign-in comes from `MigrationService` (`migration.service.ts:111`). It runs once per user, only when there is unmigrated guest data. A normal sign-in on a new device waits 5 minutes, or for a manual sync from the sync-status button, before any data appears.
   - The household is loaded only by the settings page (`household-settings.component.ts:44`), so sync pulls only your own data until that page is opened.
10. **Performance.** Every `DbService.exec()` re-serialises and persists the whole database (`db.service.ts:777`), so pulling N rows causes N full writes. `sync_log` is never pruned.

**Fix outline:** see A1, the sync redesign. The minimum fixes to ship first:
- Convert list deletes to `softDelete()`.
- Keep a per-table cursor that advances only on success, and report partial failure as an error.
- Paginate the pull.
- Apply each pull inside `execBatch()`.
- Sync immediately on every sign-in.

**Acceptance:** two-device tests, with mocked Supabase, for each of the following:
- delete propagation;
- clock skew;
- one table failing;
- more than 1000 rows;
- concurrent edits resolved by the documented policy.

### B4. Password reset link has no route - P1, Local

**Status: Done; redirect URL must be allowlisted.**

**[Verified]** `resetPassword()` sends users to `/auth/reset-password` (`auth.service.ts:222`). `auth.routes.ts` defines no such route, so the wildcard redirects to `/auth/login`. `updatePassword()` exists (`auth.service.ts:243`), but nothing in `src/app` calls it, so there is no form anywhere to enter a new password. A user who forgot their password cannot recover the account.

**Fix:** add a reset-password page that waits for the `PASSWORD_RECOVERY` session and calls `updatePassword()`. Add `/auth/reset-password` to the Supabase redirect allowlist [External].

**Acceptance:** Playwright covers the request → link → new password → sign-in flow, with mocked auth.

### B5. Household sharing does not work end to end - P1, Needs Supabase

**Status: Done; migration 004 applied 2026-11-18. The [Inferred] recursion was reproduced locally.**

**[Verified]** in code:
- `acceptInvitation()` has no caller, and there is no invitation inbox.
- `inviteMember()` only inserts a row but reports "Invitation sent" (`household.service.ts:116`). No email is sent.
- `loadHousehold()` ignores query errors, so any RLS failure looks like "no household".
- See B3.6 and B3.9: shared rows are never shown, and the household is loaded too late.

**[Inferred - confirm live]** in `002_family_sharing.sql` and `003_fix_rls.sql`:
- **Creating a household is blocked.** `households` has a `FOR ALL` policy that requires the user to already be a member, and no separate `WITH CHECK` (`002:43`). The creator is not a member yet, so the insert is rejected.
- **The creator cannot add the owner row.** The `household_members` insert depends on reading `households`, which needs membership.
- **RLS recursion.** "Members can read household" on `household_members` queries `household_members` (`003:39`). `households` and `household_members` also query each other. Expect Postgres error 42P17 (infinite recursion in policy).
- **The invitation policy fails or leaks.**
  - It reads `auth.users` (`002:66`), which the `authenticated` role cannot select, so expect "permission denied".
  - The unqualified `household_id` in `hm.household_id = household_id` resolves to `hm.household_id`. The condition is therefore always true for any member of any household.
- **Invitees cannot join.** Only owners may insert into `household_members` (`003:53`).
- **Sharing is read-only and partial.**
  - Shared SELECT policies exist only for `inventory` and `ingredients`.
  - Recipes, recipe ingredients, meal plans, and categories are not shared at all.

**Fix:** see A2, the household ownership model:
- SECURITY DEFINER RPCs (`create_household`, `invite_member`, `accept_invitation`);
- non-recursive membership helpers;
- `auth.jwt() ->> 'email'` in place of `auth.users`;
- an invitation inbox.

**Acceptance:** RLS tests prove each of the following:
- the owner creates a household;
- an invitee sees only their own invitations and can accept;
- members read and edit shared rows;
- outsiders see nothing.

### B6. Delete account deletes nothing - P1, Needs Supabase

**Status: Done; migration 004 applied 2026-11-18.**

**[Inferred - confirm live]** `UserProfileService.deleteAccount()` deletes from `users` (`user-profile.service.ts:230`). Neither migration 003 nor `SUPABASE_SETUP.md` defines a DELETE policy on `users`. RLS therefore filters the row out, the call returns no error, and the app shows "Account deleted successfully".

The comment "cascade will delete all related data" depends on which schema is live (B8):
- Under `SUPABASE_SETUP.md`, data tables reference `users` with `ON DELETE CASCADE`, so a successful delete would cascade. The delete itself is still blocked.
- Under `001_initial_schema.sql`, data tables hold `user_id TEXT` with no foreign key, so nothing would cascade.

The auth user is never removed under either schema, and the client cannot remove it.

**[Verified]** `ProfileComponent` also uses the native `prompt()` for the typed confirmation (`profile.component.ts:166`).

**Fix:**
- A `delete-account` Edge Function that uses the service role and removes all user rows, household memberships, and the auth user.
- Offer a data export first.
- Replace `prompt()` with a typed-confirmation dialog.

**Acceptance:** after deletion, every table holds zero rows for that user id, sign-in fails, and local data is cleared.

### B7. Memory-only persistence fallback is wrong - P2, Local

**Status: Done.**

**[Verified]** When sql.js cannot load, `DbService` falls back to an in-memory map that holds only three tables (`db.service.ts:116`).

The `UPDATE inventory` handler reads the id from `params[9]` (`db.service.ts:751`). The details update passes nine parameters (`db.service.ts:635`), so its id is at index 8. `setInventoryQuantity()` (`:646`) passes three. Editing in fallback mode therefore silently does nothing. Recipes, meal plans, and nutrition simply do not work in fallback mode.

**Fix:**
- Either make the fallback a real in-memory sql.js database, which needs the WASM to load at all,
- or show a blocking "storage unavailable" state instead of a half-working app.

**Acceptance:** the fallback path either round-trips every CRUD operation or is replaced by a tested error state.

### B8. Schema has no single source of truth - P1, Needs Supabase

**Status: Done in the repository; a live schema dump is still needed (Status, item 5).**

**[Verified]**
- `SUPABASE_SETUP.md:52` defines `users` and `UUID` foreign keys to `auth.users`.
- `001_initial_schema.sql` defines `user_id TEXT` with no foreign keys. It also starts with `DROP TABLE ... CASCADE` (`001:9-16`), so re-running it wipes production data.
- No migration creates `users`, although `003` alters it and the app reads it.
- `updated_at` is `TEXT` everywhere and is set by the client.
- It is unknown which schema the live project actually has.

**Fix:** see A3. Pull the live schema with the Supabase CLI, commit it as the baseline migration, and delete the contradicting SQL from `SUPABASE_SETUP.md`.

### B9. Repository hygiene - P3, Local

**Status: Mostly done; service strings are still English-only.**

**[Verified]**
- `ng-serve.err`, `ng-serve.log`, and `ng-watch.log` are tracked.
- `README.md` still describes the "Angular 20 Starter" and manual WASM copying, which `postinstall` now does.
- There is no lint script or ESLint config.
- There are 126 `any` annotations or casts in production code.
- The 21 snackbar literals in services are hard-coded English, despite en/it i18n.

### B10. Meal of the Day is unreachable - P1, Local

**Status: Done 2026-12-15.** The link is now `['/home/recipes/meal']`. `e2e/authenticated-workflows.spec.ts` clicks the button and asserts the URL and the page: it failed on the old link and passes on the fix. A grep for other absolute links outside `/home` and `/auth` found none.

**[Verified]** The "Meal of the day" button on the recipe list links to `['/recipes/meal']` (`recipe-list.component.html:5`). The route actually lives at `/home/recipes/meal` (`recipes.routes.ts`, under the `home` children in `app.routes.ts`).
- `/recipes/meal` matches the `**` wildcard, which redirects to `/auth/login`.
- `guestGuard` then sends the signed-in user to `/home`, which redirects to inventory.
- Clicking the button in the dev build landed on `/home/inventory`.

Nothing else links to the page, so the smart meal of the day (original task 3.1) cannot be reached from the UI. The existing Playwright smoke tests only assert "not Page not found" on direct URLs, which is why this passed CI.

**Fix:** change the link to `['/home/recipes/meal']`, or to the relative `['meal']`. Grep for other absolute links that are missing the `/home` prefix. A grep on 2026-11-18 found only this one.

**Acceptance:** a Playwright test clicks the button and asserts the URL and the page heading (U0 covers the general version).

## Part 2 - Missing Against The Original Plan

The original plan (commit `a03aa5e`, 16 tasks) and the security audit (`ee70179`, SEC-01 to SEC-10 and BUG-02 to BUG-25) are mostly delivered.

| Original task | Status | Notes |
| --- | --- | --- |
| 1.1 Recipe schema | Done | |
| 1.2 Notification polling leak | Done | `stopPolling()` |
| 1.3 Error handling | Done | Service messages not localized (B9) |
| 1.4 Observable leaks | Done | `takeUntilDestroyed()` everywhere |
| 1.5 Scanner stream cleanup | Done | |
| 2.1 Duplicate barcode prevention | Done | User-scoped unique index |
| 2.2 Product API cache | Done | IndexedDB via `idb` |
| 2.3 Batch DB operations | Done | Sync applies each table in one transaction; file writes are coalesced (A6) |
| 3.1 Smart meal of the day | Done | Expiry/availability scoring. Reachable again since B10 was fixed |
| 3.2 Search, filter, sort | Done | Inventory search, location/expiry filters, sort column and direction |
| 3.3 Unit conversions | Done | Used by cart, meal plan, nutrition |
| 3.4 Analytics and waste reports | **Not started** | Needs a product decision (F7) |
| 4.1-4.4 UI redesign | Done, with UX debt | Card grid, theme, bottom sheets. The phone-width review was done on 2026-11-18 and found that phone navigation is hidden, list screens are filter-heavy, and the palette is inconsistent (Part 5, U9) |
| 4.5 Loading skeletons | Done | `pp-skeleton` in inventory, recipes, cart |
| 5.1 Confirmation dialogs | Done | Delete account now uses a typed confirmation |
| 5.2 Keyboard shortcuts | Done | |

The original plan's "Future enhancements" list is also mostly built:
- authentication;
- cloud sync;
- recipe import;
- meal calendar;
- shopping list export;
- nutrition;
- voice;
- image recognition.

Two are not. **Barcode generation for homemade items** was never built. **Multi-user/household** is built but broken (B5).

Security audit items were closed in `ee70179`. Spot checks this review found them still in place:
- SEC-03: `escapeHtml` in the export print window;
- SEC-09: encoded proxy URLs;
- BUG-03 and BUG-04: sync listener and interval handling.

The 2026-08-27 plan (`145251f`) also listed four items. Three were confirmed fixed in this review:
- the database fallback now uses IndexedDB, not localStorage;
- `ProductsService` awaits cache readiness before lookups;
- the cart converts units through `UnitConverterService`, and inventory has visible sort controls.

The fourth, meal-of-day missing-ingredient labels showing ids instead of names, was not re-verified. It cannot be checked from the UI until B10 is fixed, because the page is unreachable.

Items carried over from the previous plan that are still open:
- the third-party recipe CORS proxy (A4);
- the analytics scope decision (F7);
- verifying that git history and the production bundle hold no active credentials after the 2026-08-27 rotation [External];
- a test account, or an approved Supabase mock strategy, for authenticated Playwright workflows [External]. A3's local Supabase stack can satisfy this.

## Part 3 - Worth Having: Architecture

### A1. Sync redesign - High value, Local + Needs Supabase

Replace timestamp-diff sync with an explicit protocol:
- **Server-owned time.**
  - `updated_at timestamptz` is set by a trigger.
  - A per-table monotonic cursor is taken from the server's response, not the client clock.
- **Tombstones everywhere.** Use soft delete only, with a purge job after a retention window.
- **Ordering.** Pull, then push. Each push upserts with `version` as an optimistic check, so a stale write fails and becomes a conflict.
- **One documented conflict policy.** For example, last-writer-wins per row for most tables, with `SyncConflictDialog` reserved for inventory quantity. Wire the dialog or delete it.
- **Efficient apply.** Paginate pulls (`range()`), apply each page in one `execBatch()`, and persist once per sync.
- **Error handling.** Partial failure is reported as an error with a retry, and the cursor never advances past a failed table.
- **Open screens show what a pull changed.** Done 2026-12-16 (found in U8).
  - After a pull, the sync emits a `sync` data event for each table whose local rows changed. It emits once every table is in, so a screen that joins tables never reads a half-pulled set. Tables applied before a later table failed are included.
  - Removing a former household member's rows emits the same events.
  - Screens that did not listen now do: ingredient categories (the ingredient list), the weekly shopping list, Meal of the Day, the use-it-up banner and the Diet advice tab (its suggested recipes). Ticked shopping-list and cart items stay ticked, and a dismissed banner stays dismissed. Lists track rows by id, so a background refresh keeps focus and open menus.
  - Meal of the Day keeps the recipe it shows and updates its data. It only picks a new one if that recipe is gone; "Get another suggestion" still picks a new one.
  - `e2e/sync-refresh.spec.ts` opens each list screen first on a new device and expects the pulled rows without navigating. It also changes a row remotely while a screen is open and expects the new value after a manual sync. Every case failed before the fix.
  - Nutrition logs and goals are not synced yet (see Scope), so screens that read only them need no event.
  - Known, accepted: a screen that reads several tables reloads once per changed table (the shopping list up to five times in one sync). Each reload is a local query.
- **Scope.** Add `nutrition_logs`, `nutrition_goals`, and user settings to the synced set.
- **Later.** Optionally use Supabase Realtime for live household updates once the above is correct.

### A2. Household ownership model - High value, Needs Supabase

Add `household_id` to shareable rows instead of inferring sharing from `user_id` joins. With that column:
- RLS becomes simply "a member of this row's household";
- local reads filter by `userId = me OR householdId = myHousehold`;
- edits by any member push under the row's household.

All membership changes go through SECURITY DEFINER RPCs with explicit checks. A helper `is_household_member(hh)` function avoids policy recursion.

### A3. Supabase as code - High value, Needs Supabase

- Initialise the Supabase CLI.
- Pull the live schema as a baseline migration.
- Make migrations additive only, with no `DROP TABLE`.
- Add a seed file and run a local stack for development and Playwright.
- Test RLS with pgTAP, or with SQL tests in CI against a local stack: owner, member, outsider, and invitee for every table.
- Generate TypeScript types (`supabase gen types`) and use them in `SyncService` and `HouseholdService` in place of `any`.

### A4. Edge Functions for server-side duties - Medium-High value, Needs Supabase

- `recipe-proxy`: replaces the third-party CORS proxies (`recipe-import.service.ts:344`). It takes validated public URLs only, with a timeout and a size cap.
- `delete-account`: see B6.
- `send-invitation`: sends a real email with a signed accept link.

### A5. Delivery pipeline and environments - Medium-High value, Local + [External]

- Commit the lockfile and fix CI (B1). Add `ng lint` with ESLint and a `tsc --noEmit` check.
- ~~Add Dependabot or Renovate for dependency updates.~~ Done: `.github/dependabot.yml`.
- Make CI a required check on `main` and use PRs, with Vercel preview deploys.
- Add a separate staging Supabase project for previews, so previews never touch production data.
- Add a post-deploy smoke test (B2) and an uptime probe.

### A6. Client structure - Medium value, Local

- Split `DbService` (1,197 lines) into:
  - a connection/persistence layer (OPFS/IndexedDB);
  - schema migrations;
  - per-domain repositories (inventory, recipes, meal plans, nutrition, sync metadata).
- Debounce persistence: write once per transaction or idle tick, not per statement.
- Reduce `any` usage, starting with sync and household code, and use the generated types.
- Move the components the Angular 22 upgrade marked `ChangeDetectionStrategy.Eager` to OnPush, the default since 22. Lists and forms that change plain fields after async work need signals first. Lint warns on each one.
- Move hard-coded service strings to Transloco keys.

### A7. Security headers and observability - Medium value, Local

- Add CSP, `Referrer-Policy`, `Permissions-Policy` (camera and microphone for self only), and `X-Content-Type-Options` in `vercel.json`. Allow only the Supabase, Open Food Facts, and analytics origins.
- Add client error reporting, such as Sentry or a Vercel log drain. Today production failures, including the B2 outage, are invisible until a user reports them.
- Show sync and auth failures in a user-visible status, not only in `console.error`.

## Part 4 - Worth Having: Functional

| # | Feature | Why | Depends on |
| --- | --- | --- | --- |
| F1 | Invitation inbox and join-by-link | Sharing is unusable without it | B5, A2, A4 |
| F2 | Sync status panel: last sync, pending count, errors, retry, conflict review. **Done 2026-12-22 except conflict review**, see below | Users cannot tell whether data is safe. U3 fixes the indicator and toast noise first | A1, U3 |
| F3 | Shared shopping list with live check-off | Strongest household use case | A1, A2 |
| F4 | Expiry reminders via Web Push, not only while the app is open | Core pantry value; polling only runs in an open tab | A4 |
| ~~F5~~ | ~~Data export and import (JSON backup), offered before account deletion~~ **Done 2026-12-22**, see below | Trust, portability, GDPR-style deletion | B6 |
| F6 | First-run onboarding and sample data. **Done 2026-12-22**, see below | Empty app after sign-up; the seed added one stray "Eggs" row. Builds on U2's empty states | U2 |
| F7 | Waste and consumption analytics | Original task 3.4; needs a product decision on metrics and retention | A1 |
| F8 | Barcode/label generation for homemade or bulk items. **Done 2026-12-22**, see below | Original future enhancement, never built | - |
| F9 | Accessibility pass (keyboard, screen reader, contrast) | Phone-width review done (Part 5). The automated part (U8) is done 2026-12-16; a manual screen-reader pass remains | U8 |
| F10 | Recipe scaling by servings and "cook this" inventory deduction preview. **Done 2026-12-22**, see below | Builds on unit conversions | - |

### F2: sync status (2026-12-22)

A Sync card in Settings says whether everything is in the account, how many changes wait and in which area, what failed and why, and when the last complete sync was. The toolbar button still syncs in one tap; the toast after a failed sync now has a Details button that opens Settings.

- **Reasons are sorted, not quoted:** no connection, refused by the server, sign-in expired, or unknown (`syncFailureReason()`). The server's own text only goes to the console and `sync_log`.
- **A recipe counts as waiting while one of its ingredient lines is.** The lines are pushed separately, so the badge could show nothing waiting while a recipe had arrived without its ingredients.
- **The last complete sync is stored per account on the device,** so it survives a reload. A sync in which any table failed does not move it.
- **A sync stops at the first table when the server is out of reach.** `supabase-js` retries each read for about 7 seconds, so going on through every table showed "Syncing..." for over 40 seconds.
- **Left out:** conflict review, which needs the version-checked upserts of A1.

### F6: first run (2026-12-22)

- **Guide.** An account with nothing in it (no items, recipes or ingredients) sees three first steps in Inventory instead of an empty list. Until the first sync has finished, a new device says it is getting the pantry, and never "empty".
- **Sample data, on request.** "Add sample data" adds seven items, two recipes and two planned meals, in the current language. It is offered only after a complete sync, so it never mixes with a pantry that is still on its way. A notice above the list removes it again, except samples that the user's own items, recipes or meals use.
- **Ids.** Each sample id ends with the account's id. Server ids are shared by all accounts, and this way a second device adds the same rows instead of copies. Backups leave the account's part out, also for the old "Eggs", and a restore puts in that of the account it runs in.
- **No more stray "Eggs".** New devices start empty. Devices that already have the row keep it, and the code that claims it stays.

### F8: labels (2026-12-22)

"Make a label" in the item form gives an item without a barcode a code of its own and shows a label to print, with the name, quantity, use-by date and a QR code. Scanning it in Inventory opens the item. An item that has a barcode gets a label with that barcode, for bulk goods moved to a jar.

- **A QR code with letters (`PP-` and 8 characters), not a made-up EAN.** Product barcodes are digits only, so a label can never match a product, and the product lookup skips it. The bundled `@zxing/library` can write QR codes but no EAN or Code 128, so no new library was needed.
- **The scanner now looks for QR codes in every browser,** and ignores those with a web address, which packages carry next to their barcode. The fallback scanner used to take that address as the barcode.
- **Scanning something the user already has opens it.** It used to start a new item that could not be saved, because the barcode was in use.
- **Only digits go to the product database,** from every scanner. A code that another item has is refused as soon as it is scanned, not at Save.
- **Printing has its own service** (`PrintService`). `ExportService` loads jsPDF, which would have added 142 kB to opening Inventory.
- **A label can be reused.** After its item is deleted, scanning it starts a new item with the same code.

### F10: cooking a recipe (2026-12-22)

Every recipe card has a "Cook" button. It opens the recipe with its steps, scaled to the servings wanted, and says for each ingredient what is there and what will be left. "Take from inventory" then takes it. "Mark Complete" in the meal plan opens the same preview, instead of a question without details; there the meal can also be completed without touching the inventory, and closing the preview now changes nothing (it used to complete the meal).

- **One set of rules** (`core/utils/cook-plan.ts`) for the button, the meal plan and the "Ready to cook!" chip. The chip used to show as soon as there was any amount of each ingredient.
- **What expires first is used first.** The old code said so but did not sort. A housemate's items are counted, but only they can change them. Amounts in units that cannot be compared (pieces and grams) are left alone and named.
- **All or nothing.** The items and the meal change in one transaction, planned again at that moment.
- **The meal-plan shopping list converts units too.** A 1 kg bag used to count as nothing for a recipe in grams, and 300 g plus 1 kg came to 301 g. Meals already cooked no longer ask for ingredients.
- **A planned meal's number is how many people it feeds** (#18, the owner's decision of 2026-12-22). Quantities are the recipe's times planned servings / recipe servings (`timesToCook` in `core/utils/servings.ts`): the shopping list, the cooking preview and `logMeal()` share it. A recipe that does not say what it makes counts as one serving. A new meal starts with the recipe's servings, at most 20. Meals already planned keep their number, so one left at the old default of 1 now asks for one person's share; the calendar shows the servings of every meal, so it can be seen and changed.

**What I ate (2026-12-23).** The same dialog has "Log what I ate". Until then nothing in the app wrote to the nutrition log, so the "Today" tab, the weekly report and the tips always started from zero.

- **The portion is separate from what is cooked.** A meal for four is one serving in one person's log. It starts at 1, goes in half servings, and is never more than what is cooked. It is ticked from the start only for someone who has set nutrition goals.
- **A planned meal is logged on its own day and meal type,** which the dialog shows. A recipe opened from the recipe list is logged today, as the meal that fits the time of day unless another is chosen.
- **It says what it does not know.** Ingredients without nutrition data, or measured in pieces, are named as not counted. A recipe with nothing to count cannot be logged, instead of logging 0 kcal.
- **All or nothing,** with the inventory and the planned meal. It can also be logged without touching the inventory.
- **One entry per planned meal.** The entry's id is made from the meal's id, because the table has no column for it. Completing the meal again replaces the entry, and marking it incomplete removes it. A restored backup keeps the two together.
- **The "Today" tab lists the day's entries** and can remove one. It follows changes without a reload.
- **Left as it is:** the log and the goals stay on the device (only the backup carries them), and the screen says so. Ticking "completed" in the meal's edit form does not log anything; unticking it there removes the entry without a message. Changing the day, meal, recipe or servings of a meal that was already logged does not change its entry: mark it incomplete and complete it again. Removing a meal from the plan keeps its entry. Entries of other days are in the weekly totals but have no list, so one can only be removed there by marking its meal incomplete.

### F5: backup and restore (2026-12-22)

Settings downloads a JSON backup and restores one. The profile page offers the download above Delete account. The format is in `core/utils/backup-format.ts`, the rules in `core/services/backup.service.ts`.

- **In the file:** the user's own categories, ingredients, inventory, recipes, meal plans, nutrition goals and logs, plus any housemate's ingredient that one of the user's items or recipes uses. Not the account, the household, settings, logs or sync state. A meal planned from a housemate's recipe keeps its link, but the recipe itself is not in the file.
- **A restore only adds.** It brings back what is missing, including what was deleted since, and never changes or removes a row the user has. A second restore of the same file adds nothing.
- **It syncs first and refuses to run if it cannot.** A sync pushes before it pulls, so a device that is behind would push old rows over newer ones.
- **Every value is checked against its server column.** One row the server refuses stops its whole table from syncing. One bad row refuses the file; the write is one transaction.
- **A row this device does not have gets a new id,** derived from the account and the old id. It may belong to another account: the backup may be theirs, or it may be a former housemate's ingredient. Pushing it under their id would block the table.
- **Checked once by hand, not in CI,** on plain PostgreSQL with migrations 001, 002 and 004: a second account restored the first one's backup, and one of its own that used the first one's ingredient. Every row was accepted and the first account's rows were unchanged.
- **Not repaired:** an item the user still has, which uses an ingredient of a housemate they no longer share with, goes on showing that ingredient's id. The restore adds the ingredient under a new id and does not touch the item.

### Bugs found while building it (2026-12-22)

- **Editing a recipe lost its ingredients.** The edit marked the old ingredient rows deleted, then inserted the new list. Any ingredient it kept hit the primary key, so the save failed after the old rows were gone. Fixed with an upsert in one transaction. Mocked specs had hidden it. A recipe already hit still has its old rows, marked deleted, so they can be recovered by hand; there is no automatic repair, because a recipe emptied on purpose looks the same.
- **Only the first account could sync ingredients.** Every device starts with a demo ingredient under the fixed id `ing-eggs`, and server ids are shared by all accounts, so row-level security refused every other account's whole ingredient push. The demo row now gets an id of the account's own before the first push, and stuck accounts repair themselves on their next sync. The account that already owns `ing-eggs` gets a second "Eggs" when it signs in on a new device.
- **Imported recipes could not be edited** (their steps are plain text, and the form expected JSON), and an import that named one ingredient twice failed. Both fixed.
- **Known and left alone:** writes reach disk up to 250 ms later, so a page reload within that time loses the last change.

### Recipe import, voice and notices (2026-12-23)

- **Amounts are read in English and Italian** (`core/utils/ingredient-line.ts`): fractions, ranges, "2 x 400 g", amounts at the end ("Spaghetti 320 g"), decimal commas. "To taste" is saved as quantity 0, which cooking already treats as nothing to take. The meal-plan shopping list asks to buy such a line when there is none, in any unit; it used to call it "In stock".
- **Voice uses the same signals as the keyboard shortcuts** (`KeyboardService`): add opens the form of the list, search fills in its search field.
- **Commands are English only.** The Italian interface shows the English examples; Italian commands would need their own grammar.
- **The permission question for notifications comes after signing in,** not on the login page.

## Part 5 - UX Review And Refactor

### How the review was done

On 2026-11-18 the dev build was run in Chromium with a mocked signed-in session (the same approach as `e2e/fixtures.ts`), and these combinations were checked:

| Dimension | Covered |
| --- | --- |
| Phone, 390 px, light, English | Login, register, every `/home` tab, the weekly shopping list, settings, profile, the navigation and account menus, the add-inventory and add-recipe sheets |
| Phone, 390 px, dark, Italian | Inventory, recipes, meal plan, settings, the account menu |
| Tablet, 768 px, dark, Italian | Inventory, meal plan |
| Desktop, 1280 px, light, English | Login, inventory, recipes, meal plan, profile |
| Data | An empty account, and three inventory items added through the dialogs (inventory and shopping list) |

Not reviewed:
- desktop ingredients, nutrition, cart, settings and the weekly shopping list;
- dark theme in English, and light theme in Italian;
- the nutrition sub-tabs, recipe import, barcode, OCR, image recognition and voice flows;
- sign-in, sign-up and reset against a real Supabase project;
- the ingredient, meal and nutrition dialogs;
- a manual screen-reader run.

Two findings appeared only under the REST mock, which returns `[]`/`{}`: the blank profile and the "1 pushed" toast. Each is tagged below with what is verified and what is inferred for production.

The general picture: the desktop layout is coherent, but the phone experience, which is the primary target for a pantry PWA, has three problems. Navigation is hidden. List screens put their filters before their content. Several screens dead-end. Most fixes repeat across features, so they are planned as a set of shared primitives (U0) instead of per-screen patches.

### U0. Shared UX primitives - the refactor - P1, Local

`src/app/shared/components` holds `skeleton`, `sync-conflict`, `sync-status` and `use-it-up-banner`. Each feature builds its own header, empty state, filter row and FAB stack. Build the following once and migrate every feature to them:

| Primitive | Replaces | Fixes |
| --- | --- | --- |
| `AppShellComponent`: responsive navigation driven by `NAV_TABS` with a `primary` flag. A bottom bar under 600 px, a navigation rail from 600 px, with Settings and Profile inside the shell | The toolbar brand menu in `app.component.html` and the tab bar in `home.component.html` | U1 |
| `pp-page-header`: title, count with ICU plurals, and actions that keep their text or move into an overflow menu | The per-feature `.header` blocks and icon-only pills | U2, U4, U7 |
| `pp-empty-state`: icon, title, body and a primary action. Separate copy for "nothing yet" and "all done" | The per-feature empty markup | U2 |
| `pp-filter-bar`: an always-visible search field, plus a "Filters" button that opens a bottom sheet (location, expiry, sort and direction). Shows active-filter chips; inline at 900 px and up | The four stacked `mat-form-field`s in inventory | U4 |
| `pp-fab-menu`: one primary "Add" FAB whose secondary actions carry labels (manual, scan barcode, scan receipt). It reserves bottom padding so it never covers card actions | The stacked `mat-fab` and `mat-mini-fab` buttons in inventory and ingredients | U4, U8 |
| `NotificationService` policy: background success stays silent; errors are persistent with a retry; the toast is offset above the bottom navigation | Direct `snackbar.*` calls | U3 |

**Order.** Each step migrates every feature in one change, so that two patterns never coexist.
1. U0 tests first: a phone Playwright project, a click-through navigation test and an axe baseline. These are expected to fail at first.
2. ~~Colour tokens (U9)~~ Done 2026-11-18; the primitives build on the `--pp-*` tokens.
3. The shell (U1).
4. The page header and empty state (U2).
5. The filter bar and FAB menu (U4).
6. Status and feedback (U3).
7. The calendar (U6).
8. The i18n sweep (U7), then the accessibility fixes (U8).

U5 can land at any point.

**Tests that come with it.**
- Add a `mobile` project to `playwright.config.ts` (a Pixel 7 or iPhone 13 device), next to Desktop Chrome.
- A navigation e2e clicks every visible nav item and every header action, and asserts the destination URL and heading. Today's smoke tests only check that a URL does not say "Page not found", which is how B10 passed.
- `@axe-core/playwright` runs on every `/home` route on both projects, failing on serious or critical violations.
- Unit specs for each primitive. Feature specs that query old header or FAB markup are updated in the same change.

**Acceptance:**
- All feature pages use the primitives.
- The navigation e2e and axe checks pass on both Playwright projects.
- The coverage gate still holds.

### U1. Phone navigation is hidden - P1, Local

**Status: Phone bar done 2026-12-15. Rail from 600 px done 2026-12-16 (owner go-ahead the same day). Single theme control done 2026-12-22.**

**Decision (owner, 2026-12-15):** "Pantry-first". The phone tabs are Inventory, Recipes, Meal plan and Cart. Ingredients, Nutrition, Settings and Profile sit under More. The Cart page is titled "Cart" ("Carrello"), matching its tab. The meal-plan list keeps "Shopping List from Meal Plan".

**[Verified]**
- Under 600 px the tab bar is `display: none` (`home.component.scss:213`). The only way to switch feature is to tap the "PantryPal" wordmark, which opens a menu (`app.component.html`, `navMenu`). Nothing marks it as a menu, and it is the brand position, where users expect "home".
- Settings is a `/home` child but is not in `NAV_TABS`. It and Profile are reachable only from the account icon menu.
- Profile lives at `/auth/profile`, outside the `/home` shell, so the bottom bar disappears there on wider screens.
- From 600 px up, six tabs sit in a bottom bar with labels at 0.7 rem (11.2 px), and at 0.6 rem (9.6 px) between 600 and 900 px (`home.component.scss:161,239`).
- On desktop the bottom bar is the only navigation. A side rail fits wide screens better.
- The theme can be toggled from both the toolbar and Settings.
- **Two different screens are called "Shopping List".** The "Cart" tab's page title is "Shopping List" (restock from inventory). The meal plan also has "Shopping List from Meal Plan" at `/home/meal-plan/shopping-list` (from planned meals). Navigation, page titles and voice commands should use one name for each.

**Fix:**
- ~~Build `AppShellComponent` (U0).~~ Done 2026-12-22.
- On phones, use a bottom bar with four or five primary destinations plus "More". **[External]** the owner chooses the primary set; the suggestion is Inventory, Recipes, Meal plan, Cart (restock list), plus More (Ingredients, Nutrition, Settings, Profile). The owner also picks the names for the two shopping lists.
- Use a rail at 600 px and up.
- Make the wordmark navigate to `/home`.
- Move Profile to `/home/profile` and keep `/auth/profile` as a redirect.
- Keep one theme control.

**Acceptance:** on the mobile project, every destination is reachable from visible navigation in at most two taps. Labels are at least 12 px.

**What was built (2026-12-15):**
- **Phone bar.** Under 600 px the bar is a plain `<nav aria-label="Main navigation">` with four links and a More button that opens a menu. It uses links with `aria-current="page"`, not Material's tab bar, whose tab roles do not fit a menu button.
  - A tab stays active on nested pages: Recipes on Meal of the Day, Meal plan on its shopping list.
  - More is highlighted on the four screens under it.
  - Labels are 12 px, and every target is at least 48 px tall.
- **Configuration.** `NAV_TABS` now carries `primary` (phone tab) and `wide` (six-tab bar) flags, and includes Settings and Profile.
- **Profile moved inside the shell.** It now lives at `/home/profile`, so the bar stays visible. `/auth/profile` redirects there.
- **Wordmark.** It is now a link home; the unlabelled brand menu was removed.
- **Account menu.** It links to the new Profile path, and its labels are translated.
- **Clearing the bar.** One custom property, `--pp-bottom-nav-height` (64 px plus the safe area), is set while the shell is shown. The FABs on inventory, ingredients and recipes and the snackbar sit above it, so a toast no longer covers the tabs (part of U3).
- **Wider screens.** From 600 px up, the six-tab bar is unchanged except for two things:
  - labels are 12 px (they were 9.6-11.2 px);
  - tabs stay active on nested pages.
- **Tests.**
  - `e2e/navigation.spec.ts`, at 390 px, checks every destination in at most two taps, the current-page marking, the 12 px labels, the `/auth/profile` redirect and the wordmark. At 1280 px it checks that the six tabs still work.
  - Run before the change: 12 phone tests failed and 6 desktop tests passed.
  - Run after the change: all 18 pass.
  - Checked by eye at 360 and 390 px, in English and Italian, in dark and light, with a toast showing and the FABs on screen. Nothing scrolls sideways, and the Italian labels fit ("Piano Pasti", "Carrello", "Altro").
  - `home.component.spec.ts` covers the tab split, the More highlight and the document flag.
- **Not done:**
  - ~~the navigation rail at 600 px and up~~ Done 2026-12-16, see below;
  - ~~keeping only one theme control~~ Done 2026-12-22: the toolbar button. It is one tap from every screen and the only one that works signed out. It is labelled with what it does ("Switch to light theme"). The switches in Settings and Profile are gone;
  - ~~the shared `AppShellComponent` primitive (U0).~~ Done 2026-12-22 (`shared/components/app-shell`).
  - while a toast shows, it overlaps the lower FABs on phones. It clears the bar, but toast and FAB placement belongs to U3 and U4.

**What was built (2026-12-16): the rail from 600 px.**
- **Rail.** From 600 px the six-tab bottom bar is replaced by a navigation rail down the left edge.
  - It has the same six destinations, in the same order. Settings and Profile stay in the account menu, as before.
  - It is a plain `<nav aria-label="Main navigation">` of links with `aria-current="page"`, like the phone bar. Material's tab bar and its tab panel are gone; the content area is now the page's `<main>`.
  - The rail comes before the content in the document, so Tab reaches it first, as it appears on screen.
  - Each item is an icon over a 12 px label, 80 px wide. The current item has the accent fill and a left accent edge, like the phone bar and an editor's activity bar. One font weight for every state, so a label never grows and clips when it becomes current. Hover shows the section's description, as the tabs did.
  - Nested pages keep their section marked (Recipes on Meal of the Day, Meal plan on its shopping list).
- **Short and notched screens.** Under 480 px of height (a phone on its side), the items shrink to 48 px, so all six fit at 844×390 without scrolling. On anything shorter the rail scrolls on its own, never the page. It is padded for the left and bottom safe areas.
- **No bar to clear.** `--pp-bottom-nav-height` is now 0 from 600 px, so the FABs sit 24 px from the corner and toasts at the bottom. Under 600 px nothing changed.
- **Initial bundle.** Dropping the tabs module took the initial bundle from 1.43 to 1.36 MB.
- **Meal-plan header.** From 769 px the header is one row: month title, view toggles, Today, shopping list, Add Meal. It needs about 950 px of viewport beside the rail. Below that, the title used to wrap onto two lines and Add Meal dropped under the toggles; this already happened from 769 to 850 px before the rail, and to 900 px with it. The header now wraps as a whole, so the controls move to a second row together and the title stays on one line.
- **Touch.** The rail's description tooltips are hover only (`matTooltipTouchGestures="off"`). On a touch screen Material's tooltip set `touch-action: none` on every item, so a rail taller than the screen could not be dragged to scroll.
- **Tests.**
  - `e2e/navigation.spec.ts`:
    - At 1280 px, each rail item opens its screen in one click and is marked current. The rail runs down the left edge beside the content, from the toolbar to the bottom. A nested page keeps its section marked, the rail comes before the content in Tab order, and the FAB has no bar to clear. Labels are whole and at least 12 px, in English and Italian.
    - At 599 and 600 px exactly one main navigation shows: the bottom bar, then the rail.
    - At 844×390 all six items are on screen and at least 48 px tall.
    - At 700×300 on an Android touch screen the rail overflows, scrolls, and no item blocks touch scrolling. This failed before the tooltip change.
    - All 15 new checks failed before the change. The old 1280 px checks (`a[href]:visible`) passed either way, so they were replaced.
  - `e2e/feedback.spec.ts`: on a wide screen the toast sits at the bottom, clear of the rail. It used to check that the toast sat above the bottom bar.
  - `e2e/wide-layout.spec.ts` (new): with seeded data, no `/home` screen scrolls sideways at 600, 768, 900 or 1280 px. The rail takes 80 px from every screen, while their own breakpoints still go by the viewport. At 800 and 900 px the meal-plan title is one line and Add Meal sits beside the view toggles (both failed before the header change). Each screen's seeded marker is shared with `accessibility.spec.ts` (`SEEDED_SCREENS` in `e2e/seed.ts`).
  - `home.component.spec.ts`: the rail's links, its place before `<main>`, and the current section on a nested page.
  - Checked by eye: the inventory before and after at 1280×800 and 768×1024, in dark and light; every `/home` screen at 600, 768 and 900 px in English and at 600 px in Italian, dark; the meal-plan header at 390, 768, 800, 900 and 1280 px; and 844×390. At 1280 px the inventory shows three columns instead of four and at 900 px the nutrition tiles sit three and one, since the content is 80 px narrower.
- **Not done:**
  - **Meal-plan month grid on tablets and small laptops (a product decision, not decided here).** The calendar opens in the month grid from 600 px (`PHONE_QUERY`, viewport width) and in week view below. With the rail, a meal name's visible width out of its full width (in px, seeded "Tomato pasta") measured: 0 of 65 at 600 and 680 px; 2 of 65 at 760; 3 of 78 at 840; 14 of 78 at 920; 26 of 78 at 1000; 40 of 78 at 1100; 54 of 78 at 1200; 66 of 78 at 1280; whole from about 1440. Without the rail, 600 px showed one letter, so the grid was already unreadable on tablets. Opening in week view up to about 700 px would not be enough. The choice is between opening in week view up to about 1300 px (or measuring the content instead of the viewport), or keeping the month grid as an overview where names are cut. Until then, the week and agenda views are the readable views below about 1300 px.
  - **Expanded rail or drawer.** On very wide screens (1240 px and up) Material suggests a drawer or a rail with labels beside the icons. The 80 px rail is used at every width from 600 px.

### U2. Dead ends and misleading states - P1, Local

**Status: Done 2026-12-15.** See "What was built" at the end of this item.

**[Verified]**
- **Blank Profile.** `profile.component.html` renders `@if (loading())` and `@else if (profile())`, but has no `@else`. When `getProfile()` returns null, the page is empty below the toolbar, with no message, retry or sign-out. Under the mock this happened on every load. **[Inferred]** in production it happens whenever the `users` row is missing or the request fails.
- **The Cart page says "Nothing to buy 🎉 / Your pantry is fully stocked!" when the pantry has no items at all.**
- **Empty lists have no action.** The recipe empty state is only "No recipes yet." The inventory empty state has a hint but no button. On a phone, the filters push the inventory empty state to the bottom edge, where its hint text is cut off.
- **A button overlaps its icon on the weekly shopping list.** In the "No Meal Plans Found" state at 390 px, the "Go to Meal Plan" button is drawn over a second calendar icon.
- **B10** (Meal of the Day link) is a dead end in this group, but is tracked in Part 1 because it is a functional break.

**Fix:**
- Use `pp-empty-state` everywhere, with a primary action ("Add item", "Add recipe", "Import recipe").
- The Cart page tells "pantry empty" apart from "nothing below minimum stock".
- Profile gets error and empty states with Retry and Sign out.

**Acceptance:** unit tests cover each empty and error branch. An e2e test checks that a fresh account sees an action on every list screen.

**What was built (2026-12-15):**
- **`pp-empty-state`** (`src/app/shared/components/empty-state`): an icon, a title, an optional message and projected actions. It uses the theme tokens, and its icon is hidden from assistive technology.
- **Inventory.** "Add Inventory Item" when the pantry is empty; "Clear Filters" when filters hide everything.
- **Recipes.** "Add Recipe" and "Import Recipe". Recipes also gained a "No recipes match your search" state: before, a search with no results said "No recipes yet".
- **Ingredients.** "Add Ingredient", plus a no-match state.
- **Cart.** "Your pantry is empty" with "Go to Inventory" when there is no inventory at all. "Nothing to buy" (nothing below minimum stock or past its date) only when items exist.
- **Cart expiry.** Cart now decides "expired" with the shared calendar-day count, so an item due today is no longer treated as expired.
- **Weekly shopping list.** Uses the shared component, so the 64 px icon rule no longer draws over the "Go to Meal Plan" button. Its empty-state text is translated. The rest of the screen is still English-only literal text, which is U7. (Translated in U7.)
- **Profile.** When loading fails or the `users` row is missing, Profile shows "We couldn't load your profile" with Try again and Sign out, instead of a blank page.
- **Found by the new e2e test: dialogs had no `role="dialog"`.** `MAT_DIALOG_DEFAULT_OPTIONS` in `app.config.ts` listed only three options. Material uses that object instead of `new MatDialogConfig()`, so every dialog lost `role="dialog"` and the other defaults, and screen readers did not announce them as dialogs. The provider now spreads `new MatDialogConfig()` first. This also restores `closeOnNavigation` (a dialog closes when you navigate away). Dialog sizes are unchanged, because `maxWidth` has no default. (This is a U8 item.)
- **Tests.**
  - Unit specs cover the component, the Profile error state (Try again reloads, Sign out signs out), and Cart's empty-pantry and nothing-to-buy states and its expiry rule.
  - `e2e/empty-states.spec.ts`: on a fresh account, Inventory, Recipes, Cart and the weekly list each offer an action, and the action works.
- **Not covered:** Ingredients by e2e, because a fresh account is seeded with an "Eggs" ingredient (F6).
- **Checked by eye** at 390 px in dark and light: Inventory, Recipes, Cart, the weekly list and the Profile error state. Two issues seen, both outside U2:
  - on a phone the Inventory empty state sits below the fold, under the four stacked filters (U4); the add FAB is still on screen;
  - when the profile request fails, a toast shows the raw server response (here "down"), from the existing error handling. This is recorded under U3.

### U3. Status and feedback - P2, Local

**Status: Done 2026-12-15.** See "What was built" at the end of this item.

**[Verified]**
- **The sync indicator is invisible in the light theme.** The icon colour is `var(--primary-color)` (`sync-status.component.scss`, the `:not(.error)…` rule) on the primary-coloured toolbar, so only the badge dot shows. The dark theme is fine.
- **Background syncs announce themselves.** `sync.service.ts:157-160` shows "Synced: N pushed, M pulled" after any successful sync that moved at least one row, including the sync on sign-in and the 5-minute auto-sync, not only after a manual sync. Under the mock it appeared on the first page load ("Synced: 1 pushed, 0 pulled", with no user edits) and again after each item was added. **[Inferred]** in production a household or multi-device user sees it whenever another device has changed something.
- **The toast covers the bottom tab bar on desktop,** hiding two of the six tabs while it shows.
- **Some error toasts show raw server text.** When the Profile request fails, the toast reads the raw response body (seen as "down" under a mocked 500). Error toasts should say what failed in the user's language. **[Verified 2026-12-15]**
- **The sync button's only label is its tooltip,** and the signed-out tooltip is an English literal.

**Fix:**
- Silent success for background sync. A toast only for user-started sync or errors.
- An on-primary icon colour token. Under U9 the toolbar becomes a neutral surface, which removes the clash altogether.
- Offset the snackbar above the navigation.
- An `aria-label` from Transloco.
- The full status panel is F2. Error reporting is A7.

**Acceptance:**
- An auto-sync or sign-in sync that pulls rows shows no toast. A manual sync still confirms.
- The desktop toast does not cover the navigation.
- The indicator passes 3:1 non-text contrast in both themes.

**What was built (2026-12-15):**
- **Quiet background sync** (`SyncService.syncNow`). Only a sync the user starts with the sync button confirms its outcome: "Synced: N sent, M received", or "Everything is up to date". Background syncs (sign-in, the 5-minute auto-sync, back online, after migration) behave as follows:
  - quiet on success;
  - quiet when offline or signed out, because the indicator shows that state (the old code toasted "No internet connection" every 5 minutes while offline);
  - a failure is reported once until it changes, including the unexpected-error path, which used to toast on every run;
  - conflicts are always reported.
  - All sync messages are translated.
- **Readable error toasts** (`ErrorHandlerService`). A toast now reads "<what failed>. <detail>", and raw server or library text only goes to the console. The detail is:
  - "Check your connection and try again." when the request never reached the server;
  - "Your session has expired. Sign in again." for an expired session;
  - "Please try again." otherwise.

  The exceptions are the messages our database functions raise for users (an allowlist in `USER_FACING_SERVER_MESSAGES`) and errors the app throws as `UserFacingError`; these are shown as they are. Before translations load, the detail falls back to English.
- **The sync badge was stale.** `syncStats` was a `computed()` over a database read, so it was worked out once, and the badge kept showing "1 unsynced change" after the change had synced. It now recounts when the sync status, the last sync time or local data changes (`DataEventsService`).
- **The sync button** has an `aria-label` that matches its tooltip. The tooltip and the signed-out label are translated, with real singular and plural forms.
- **Contrast.** The indicator icon is `text-muted` on the neutral bar (since U9), and the theme check now also covers the indicator's normal and error colours on the bar at 3:1.
- **Toasts** sit above the bottom bar at every width (U1's `--pp-bottom-nav-height`). On phones the FABs move up by `--pp-fab-lift` while a toast is shown. `SnackbarService` sets `has-toast` on `<html>`, and a replaced toast closing does not clear it.
- **Tests.**
  - Unit specs cover the error-message rules, the sync feedback rules (background versus manual), the badge recount and the toast flag.
  - `e2e/feedback.spec.ts` checks four things: no sync toast after the sign-in sync; a manual sync confirms and the button has a name; at 1280 px the toast sits above the navigation; at 390 px the FABs sit above the toast. All four failed against the old code. (The first test watches a 6 s window, because the old toast appeared about 2 s after load.)
- **Not done:**
  - the "Close" label on toasts and the "Failed to …" contexts at call sites are still English (U7; done there);
  - the full sync status panel is F2.
- **Found along the way:**
  - on first sign-in a "1 item migrated to your account!" toast announces the seeded "Eggs" guest row, which is F6;
  - `tsc -p tsconfig.spec.json` reports about 1,100 type errors in existing specs (private-member access in hand-built fakes, partial mock types). CI does not run that check, and the specs pass under Vitest.

### U4. Phone list screens put controls before content - P2, Local

**Status: Done 2026-12-15.** See "What was built" at the end of this item.

**[Verified]**
- **Inventory:** at 390 px and at 768 px, search, location, expiry and sort each take a full-width row, and the sort direction arrow sits alone on a fifth row. About 400 px of controls come before the first item. On an 844 px phone only one card is visible below the toolbar.
- **The FAB stack covers card actions.** Inventory has three stacked FABs (add, barcode, receipt OCR) with no visible labels, and ingredients has two. At 390 px the cards are full width, and the stack sits over their right edge, including the delete button of the first card.
- **Recipe header actions become icon-only.** Under 600 px, the "Meal of the day" and "Import recipe" buttons lose their labels and become unlabelled pills (`recipe-list.component.scss:143`).

**Fix:** use `pp-filter-bar`, `pp-fab-menu` and `pp-page-header` (U0).

**Acceptance:** at 390 x 844 with three items:
- the controls above the list take at most 140 px;
- at least two item cards are fully visible without scrolling;
- with the list scrolled to its end, no FAB overlaps a card action.

"Controls" is measured inside the scrolling content panel, from the bottom of the app toolbar to the top of the first item card. The items have no expiry date, so the "Use it up" banner is absent. Before the change this was 555 px, with no card fully visible; after it, 139 px with three cards visible.

**What was built (2026-12-15):**
- **`pp-page-header`**: the title and its stats on one row, and an optional row of actions that keep their text labels.
  - Used on Inventory, Ingredients, Recipes and Cart.
  - Counts use one and many keys ("1 item", "3 items"); there is no ICU transpiler, which stays with U7.
  - Recipes' "Meal of the Day" and "Import Recipe" no longer lose their labels under 600 px.
- **`pp-filter-bar`**: an always-visible search field.
  - Filters arrive as `<ng-template ppFilters>` and render in exactly one place: inline from 900 px, otherwise behind a "Filters" button with an active count, in a sheet (`MatDialog` with the app's bottom-sheet class).
  - The sheet has "Clear filters" and "Done". The sort field and its direction button stay together.
  - The search field no longer reserves hint space (`subscriptSizing="dynamic"`).
  - `focusSearch()` replaces each list's `#searchInput` for the keyboard shortcut.
  - "Sort by", the sort options and the direction label are translated.
- **`pp-fab-menu`**: one action becomes a single FAB (Recipes). Several actions become one "Add" FAB that opens a menu with labelled items, manual entry first: Inventory (add, scan barcode, scan expiry) and Ingredients (add, scan barcode).
  - The host element is an 88 px spacer at the end of the list, so the last card stops above the button.
  - The button is fixed above the bottom bar and moves up for a toast (U3).
  - Actions run inside the click, so "Scan expiry" still opens the file picker.
  - **Trade-off:** manual add on Inventory and Ingredients now takes two taps (FAB, then "Add …").
- **Phone padding.** Under 600 px the list screens drop their own 16 px padding, because the app shell already pads the content. Cards gain 32 px of width.
- **Escape.** It used to clear all inventory filters; it now does nothing while a dialog is open, so closing the filters sheet keeps them.
- **Change detection.** The filters sheet renders outside the screen's view, and the app shell is OnPush, so Inventory's `applyFilters()` now calls `markForCheck()`. Without it the list and the Filters count did not update after a change in the sheet.
- **Cleanup.** The per-screen header, filter and FAB-stack styles, and the global `.fab` rule, were removed. The global `.header` and `.filters` stay, because Meal of the Day, meal plan and nutrition still use them.
- **Tests.**
  - `e2e/phone-lists.spec.ts` checks the following at 390 × 844 with three items: controls ≤ 140 px and at least two cards fully visible; no FAB over a card action when scrolled to the end; the Filters sheet, where Escape keeps the filter and the count shows; the FAB menu order; the Recipes labels. At 1280 px it checks that the four controls stay inline in one row.
  - Before the change, five of the six tests failed (the 1280 px check already passed).
  - Unit specs cover the three components.
  - `e2e/feedback.spec.ts` now measures the new FAB.
- **Not done:**
  - active-filter chips (the count on the Filters button stands in for them);
  - an overflow menu for header actions (labels fit at 360 px, so it is not needed yet).

### U5. Sheets and forms - P3, Local

**[Verified]**
- **The add-recipe sheet clips the first field's floating label** ("Recipe Name") under its sticky header at 390 px.
- **Escape needs two presses in the add-inventory sheet.** The ingredient autocomplete opens on focus, so the first Escape closes the panel and only the second closes the sheet.
- **Expiry dates use the native date input,** so the format follows the browser locale (mm/dd/yyyy in en-US Chromium), not the app language.

**Fix:**
- Pad the sheet content below the header.
- Open the autocomplete on input, not on focus.
- Use `MatDatepicker` with a date adapter locale bound to the active Transloco language.

**Acceptance:** sheet snapshots at 390 px show every label in full. An Italian session shows dd/mm/yyyy.

**What was built (2026-12-15):**
- **Clipped label.** The cause was not the sheet header. Material's `.mat-mdc-dialog-title + .mat-mdc-dialog-content { padding-top: 0 }` wins over every per-dialog rule, and the outlined field's floating label sits above the field box, inside the scroll container. One global rule in `styles.scss` with a higher-specificity selector restores 16 px under every dialog title. The add-item sheet's own padding rule never applied: it selected the `mat-dialog-content` element, but the template uses the attribute. It was removed with the other dead rules there.
- **Escape.** Material has no "open on input" option. The ingredient list now stays empty until the user types, and Arrow Down still opens it. An autocomplete with no options stops listening for Escape, so one press closes an untouched sheet. Once suggestions are showing, the first Escape closes only the list.
- **Dates.** `LocaleDateAdapter` (`core/services/locale-date-adapter.ts`) is provided once in `app.config.ts`. It follows the Transloco language, using a browser locale of the same language when there is one (English on an en-GB browser shows dd/mm/yyyy). It reads typed numeric dates in the locale's day/month/year order; `Date.parse` read an Italian "05/12/2026" as 12 May. It reads `YYYY-MM-DD` as a local date, not UTC midnight. The meal-plan dialog and the weekly list dropped `MatNativeDateModule`, which gave them their own adapter. The add-item expiry is a `MatDatepicker` bound to a `Date`, stored as a local `YYYY-MM-DD` string. Text that is not a date blocks saving instead of silently dropping the expiry.
- **Drag handle.** It sat at the sheet's left edge because it restyled Material's absolutely positioned `::before`, which Material uses for its forced-colors outline. It now lives on `::after`, centred.
- **Tests.** `e2e/sheets.spec.ts` at 390 px, with an en-US browser in New York: labels on four sheets, one-press Escape, suggestions and Escape order, the Italian round trip (typed, saved, reopened, Monday-first calendar) and invalid text. Against the old code, 4 of the 5 fail; the typing test is a guard. Unit specs cover the adapter in en, en-GB and it, and the sheet's suggestions and expiry.

**Scanned expiry dates (found in U5, fixed 2026-12-22).** `OcrService.extractExpiry()` read every `nn/nn/yyyy` label as month first, so an Italian "05/12/2026" became 12 May and "31/12/2026" was rejected. A label's order depends on the product's market, not the app language, so the numbers decide when they can: a number over 12 is the day. An ambiguous date follows the app locale's order (`LocaleDateAdapter.dateOrder()`). The range check counts local calendar days, so a label that expires today is accepted. Still open: only the first date on a label is read, so one that prints the packing date first is not recognised.

**Also noticed during U5 (not fixed):**
- ~~**The calendar on phones**~~ Done 2026-12-22. Under 600 px the calendar opens as a centred dialog (`touchUi`) that fits a 360 x 640 screen, instead of a popup over the sheet header. `PhoneDatepickerDirective` applies it to all four date fields. Dates can still be typed.
- **`InventoryEditDialog.expiryExample()`** builds an `Intl` formatter on every change-detection pass. Cache it per locale if the sheet ever feels slow.
- **The language is lost on a quick reload.** For a signed-in user, `LanguageService.getSavedLanguage()` returns `null` when `user_settings` has no row yet, and never falls back to `pp-language` in localStorage. The row only exists once the debounced database save has run (U7). Fixed in U7.

### U6. Meal-plan calendar on phones - P2, Local

**[Verified]**
- **At 390 px the default month grid is unreadable.** It shows seven columns about 45 px wide and empty cells about 150 px tall, so one month needs roughly 800 px of scrolling.
- **The week starts on Sunday, hard-coded.** See `meal-plan-calendar.component.ts:68,93` and `weekly-shopping-list.component.ts:64`. Italian users expect Monday.
- **Dates stay English in an Italian session.** The weekday names (`weekDays = ['Sun', …]`) and the month title ("November 2026") do not change.
- **Six toolbar controls have no accessible name:** the view toggle, Today, shopping list, and the previous and next buttons.

**Fix:**
- Default to the week or agenda view under 600 px. The toggle already exists.
- Derive the names from `Intl.DateTimeFormat` for the active language. Take the first day from `Intl.Locale`'s week info, with a per-language fallback (Monday for `it`). Angular's `getLocaleFirstDayOfWeek` would need extra locale data registered, so it is not used.
- "Add Meal" and the other meal-plan labels stayed English in the Italian session. They go into the U7 sweep.
- Label the toolbar.

**Acceptance:**
- An Italian session shows "lun"-first weekdays and "novembre 2026".
- The mobile e2e opens on the week view.

**What was built (2026-12-15):**
- **Week view.** The view toggle has a third option, Week, and it is the default under 600 px. It lists all seven days, empty ones included, each with its own add button, so a meal can be planned for any day without the month grid. It shares its day row with the agenda. Previous and next move a week at a time in this view and a month otherwise, and the title is the week's range ("14–20 dic 2026"). Switching to the week on the month that holds today shows this week.
- **Names and week start.** The calendar uses the app's `LocaleDateAdapter` (U5), now injectable by its own class. Weekday and month names come from it, so they change with the language without a reload. `getFirstDayOfWeek()` reads `Intl.Locale` week info. Firefox has none, so it falls back to the locale's region: a CLDR list of Sunday-first regions, Monday everywhere else. The weekly shopping list's "This week" and "Next week" use the same start.
- **Bug found by the unit tests.** `DateAdapter.localeChanges` emits `undefined` every time, so a signal built on it never changed and the names would have stayed in the first language. The calendar counts the emissions instead.
- **Loading.** The calendar loads exactly the days it shows: the week, or the 42-day month grid. The grid's leading and trailing days now show their meals; before, only the month's own days did. It also reloads when the language changes, since a new week start moves the days shown.
- **Toolbar.** Previous, next, the three view options, Today, the shopping list and Add have names and tooltips in both languages. On phones the view toggle drops Material's checkmark (the fill shows the choice) and Add is icon-only, so the whole toolbar fits one row at 360 px. Month-grid columns are now equal width (`minmax(0, 1fr)`); a meal name used to widen its day.
- **Tests.** `e2e/meal-plan.spec.ts` at 390 px: opens on this week with the right title, steps a week at a time, Italian names with Monday first in both views, and labelled toolbar controls that fit the card at 390 and 360 px. All four fail against the old code. Unit specs cover the week helpers (`core/utils/week.ts`), the adapter's week start (with and without week info) and ranges, the calendar's views, names, ranges and navigation, and the shopping list's Monday-first weeks.

**Not done here:**
- Meal-type labels ("DINNER"), the "Meal added to plan!" toast and the meal cards' action labels are still English in Italian. They are part of the U7 sweep.
- ~~The datepicker's `touchUi` on phones (noted in U5) is unchanged.~~ Done 2026-12-22, see U5.
- ~~`MealPlanService.getPlanForMonth()` has no callers left.~~ Removed 2026-12-22.
- In the month grid on a phone, a meal shows only its first letter. The week view is the readable view there.

### U7. Copy and i18n - P2, Local

B9 counted 21 snackbar literals in services. This item covers templates and copy, and the counts come from a heuristic grep:

- **Literal text in templates:** 46 English text nodes across 9 templates. Examples are:
- the account menu ("Profile", "Settings", "Logout" in `app.component.html`);
- inventory's "Sort by" and "Expiration" (`inventory-list.component.html:47-49`);
- the meal plan's "Add Meal".

These appeared in English in the Italian session, as did the household description on Settings. Both storage banners are also literal in the template, but they did not render in this session.
- **Literal `aria-label`s:** 5 hard-coded English values.
- **Snackbar literals:** 46 literal `snackbar.*('…')` calls across services and components.
- **Plurals:** "1 items" on ingredients and "0 / 0 items" on the shopping list.
- **Raw ids:** the ingredient card shows the category id `cat-fridge` instead of its name.
- **Jargon:** "start: 3d · repeat: 1d" for expiry reminders. Better copy: "Remind 3 days before, then daily".
- **Units:** "pcs" is not translated.

**Fix:**
- Transloco keys for everything above.
- ICU plurals via `@jsverse/transloco-messageformat`.
- Category names from the category table.
- A lint check that fails on new literal template text.

**Acceptance:** an Italian session shows no English on any `/home` screen, the account menu or the banners. The lint check runs in CI.

**What was built (2026-12-16):**
- **The guard first.** `scripts/check-i18n.mjs` runs in `npm run lint`, so CI runs it. It started at 267 findings and was the worklist for the sweep. It checks four things:
  - **Templates.** All 38 are parsed with Angular's own compiler: 34 files and 4 inline `template:` strings. It flags literal text, literal user-facing attributes (`aria-label`, `placeholder`, `matTooltip`, ...), and string literals a binding displays (`[matTooltip]="x ? 'A' : 'B'"`, `label:` in bound object literals). Icon ligatures and a short allowlist (the brand, unit symbols, example values) are skipped.
  - **TypeScript.** String literals passed straight to the snackbar, to `errorHandler.handle` or `handleWithMessage` (also through `?.`), or to a dialog's `title`, `message`, `confirmLabel`, `cancelLabel` or `requireText`. A component that imports a datepicker must call `provideDatepickerIntl()`.
  - **Translation files.** en and it have the same 767 keys. Each message takes the same `{{ params }}` in both languages. Plural objects have `other`.
  - **Used keys.** Every key-shaped literal in the code whose first part is an en.json section exists (852 references). Prefix helpers such as `this.t('x')` (meaning `export.x`) are followed.
  - A mutation run (a typo'd key, a renamed param, a missing `other`, an extra key) fails with each one named.
- **Plurals (a deviation from the plan).** `@jsverse/transloco-messageformat` is not used. It compiles messages with `new Function`, which the Content-Security-Policy does not allow (no `'unsafe-eval'`), and its current release peers on a beta of `@jsverse/utils`. Instead, `PluralService` and the `ppPlural` pipe pick the category with `Intl.PluralRules` from nested `{ one, other }` keys, falling back to `other`. This fixes "1 items", "0 item migrated", "Detected 1 possible items" and "deducted 1 ingredient(s)".
- **Keys.** From 515 to 767 per language. Newly translated:
  - the weekly shopping list, recipe import, image recognition, meal of the day, sync conflicts (entity names and field labels), reset and forgot password, household settings, the voice overlay, and the meal plan's meal types, cards and toasts;
  - every toast, including "Close" (with an English fallback before translations load);
  - every "Failed to …" context, and every confirm dialog. Account deletion asks for "ELIMINA" in Italian, matching the prompt text that already said so;
  - PDF, CSV and print exports, and the expiry push notification, with dates in the active locale.
- **Errors.** `UserFacingError` carries a key. Database read-only rows, avatar checks, recipe-import refusals, barcode-scanner failures and the migration 004 server messages (`errors.server.*`) are translated. Inline errors (recipe import, barcode scanner, household load) no longer show raw library or server text; it stays in the console. A private recipe URL now says why it was refused; it used to show the generic import failure.
- **Units.** Stored values are unchanged (`pcs`). `ppUnit` and `PluralService.quantity()` show short labels: Italian "pz", "cucchiaio"/"cucchiai", "tazza"/"tazze". They are used on inventory chips, the cart, the shopping list and the exports. Quantities show up to two decimals ("1.5 kg", where the shopping list said "1.50 kg"). The inventory sheet's unit menu uses the long names, like the recipe sheet's.
- **Category id.** Real categories already came from the table. The id showed only for the demo row, whose `cat-fridge` category has no table row; it now reads "Fridge" / "Frigo".
- **Reminder copy.** "Remind 3 days before, then daily" / "Avvisa 3 giorni prima, poi ogni giorno", with plurals.
- **Found in review (the seeded walk and a sweep of every TypeScript string):**
  - **Diet advice.** The Advice tab's insights were English sentences built in `DietAdviceService`. The service now returns keys with parameters (`nutrition.tips.*`), and the view translates them, so they also follow a language switch.
  - **Storage warning.** "Persistence is unavailable…" went through `this.snackbar?.warning(...)`, which the guard's pattern missed. It is translated now (`app.persistenceUnavailable`), and the guard matches `?.`. `DbService` looks Transloco up when it warns rather than injecting it, so building the database never depends on the translation stack.
  - **Recipe ingredient picker.** An ingredient without a category showed an English "Other" badge, made up in `DbService.getAvailableIngredients()`. That method now returns no name, and the picker shows no badge, or "Frigo" for the demo row.
  - **Datepicker labels.** The toggle's "Open calendar" and the calendar's "Previous month" and "Choose month and year" are Material's English defaults. `TranslocoDatepickerIntl` translates them and redraws on a language change. Each of the three components with a datepicker provides it (`provideDatepickerIntl()`). It is not provided at the root, because importing the datepicker package from eager code moved the whole datepicker into the initial bundle (1.43 MB to 1.63 MB, over the 1.5 MB budget). The components also import the datepicker's standalone directives rather than `MatDatepickerModule`.
- **Page titles.** Route `title`s are keys, translated by `TranslocoTitleStrategy`. A title follows a language change without navigating. A route without a title now resets to "PantryPal"; it used to keep the previous page's ("Sign In - PantryPal" on Inventory).
- **Language.**
  - **Reload fix.** A signed-in user falls back to `pp-language` when their `user_settings` row has not been saved yet, which is the U5 finding. Unsupported stored values are ignored, and blocked site data no longer throws.
  - **Document language.** `<html lang>` follows the app language.
  - **Startup.** The active language now loads in the app initializer (5 s cap). The Playwright run found the sign-in migration toast showing the raw key `sync.migrated.other`, because it fired before en.json had loaded.
- **Tests.**
  - **Shared helpers.** `src/testing/transloco-testing.ts` gives specs the real en and it files: `translocoTesting()` for TestBed, and `fakeTransloco()` and `fakePlural()` for specs that build a service without DI. Specs therefore assert the English a user sees, and a misspelt key fails. Twenty-one hand-written translation stubs were replaced.
  - **New unit specs.** Plurals and units (with both pipes), the title strategy, the language fallback and `<html lang>`, and the snackbar's "Close".
  - **New e2e.** `e2e/italian.spec.ts` covers:
    - the account menu, the page title and `<html lang>`;
    - the demo ingredient card, its delete dialog and the toast with "Chiudi";
    - an immediate reload staying Italian;
    - the datepicker labels on a sheet, on the shopping list and in its calendar;
    - a session that starts in Italian showing its first toast (items migrated) in Italian rather than as a key.

    The first three fail against the pre-U7 code; the reload one fails because the language falls back to English. The datepicker test fails against the first U7 commit with "Open calendar".
  - **Italian walks.** Two Playwright probes, both at 1280 and 390 px, compared the visible text, `aria-label`s, titles, placeholders and tooltips against every English string whose Italian differs and a list of common English words.
    - **First walk: empty states.** All ten `/home` routes and their FAB menus. It found nothing, but most screens had no data.
    - **Second walk: seeded data, entered through the Italian UI.** The data was an ingredient; a pantry item expiring in two days below its minimum stock; an expired item in kg; a recipe using that ingredient in tablespoons; a meal planned for today; and nutrition goals.
    - **What the second walk covered.** 52 states: the ten routes; the add and edit sheets; the week, agenda and month views; the three nutrition tabs; and each datepicker's calendar, in day and year view.
    - **What it found.** The datepicker labels and the "Other" badge above. With them fixed, the only hits are "(min)" and the Italian "all'inventario". A sweep of every TypeScript string literal found the diet advice and the storage warning.
  - **Totals.** 960 unit tests in 75 files. Coverage: statements 84.27%, branches 75.51%, functions 83.6%, lines 84.88%. Playwright: 84 passed, 1 skipped. One full run had a one-off failure in the U5 "not a date" sheet test under four workers; it passed alone three times and in the next full run. The production build's initial total is 1.43 MB, as before.

**Not done here:**
- **Voice commands are English-only.** The parser matches English phrases, so the overlay's suggestions stay English, and the Italian prompt says "Prova a dire (in inglese):". The help list logged to the console is English.
- ~~**Number formats.**~~ Done 2026-12-22. `ppNumber`, `ppQuantity` and `ppDateTime` (`shared/pipes/number.pipe.ts`, `NumberFormatService`) format with `Intl` in the active language: "1,5 L", "5 dic 2026, 14:30". Angular's `number` and `date` pipes use a `LOCALE_ID` fixed at start-up, so the i18n check now rejects them, and `toFixed`, in templates. The PDF, the print view and the copied text use the same quantities; the CSV keeps plain numbers ("1.5"), so a decimal comma cannot split a column. The Profile dates were English in Italian too; the seeded walk had not seen them, because the seed had no profile row.
- **User data is not translated.** This covers ingredient and recipe names, including the demo "Eggs". An imported recipe without instructions saves "No instructions available" in the language active at import time.
- ~~**Household load error.**~~ Fixed 2026-12-22. Its text was fixed when the load failed; the service now keeps the error and translates it when it is read. (An earlier note here called this "not a bug": the first test passed only because the start-up sync reloaded the household just after the switch.) The sync button's label had the same flaw, from a `computed()` that called `translate()`, and now re-renders with the rest of the app.
- **Limits of the guard.** Dynamic keys (`'mealPlan.' + type`) cannot be checked statically. English built in TypeScript outside the checked calls is not caught: the diet advice was found by a sweep, not by the guard. The seeded walk covers what renders with that data.
- **Datepicker outside click (checked 2026-12-16: not a bug).** The U7 testing recorded that a calendar ignores a click outside it. A timed check showed the calendar does close on an outside click and on Escape. Material ignores `close()` only during its 120 ms opening animation, so a click about 50 ms after opening does nothing and the next one closes it. The tests had clicked inside that window. No change was made.

### U8. Accessibility - P2, Local (the automated part of F9)

**[Verified]**
- **Icon-only controls lack accessible names.** A heuristic script counted 3 on inventory, 6 on meal plan and 4 on ingredients (edit and delete icons, FABs). `matTooltip` is not an accessible name.
- **Recipe cards are not keyboard-operable.** They are clickable `div (click)` elements with no role, tabindex or key handler (`recipe-list.component.html:30`).
- **Contrast:**
  - the light-theme sync icon (U3);
  - the 9.6-11.2 px navigation labels (U1);
  - the expiry-warning chips and small primary-coloured links (U9).

**Fix:**
- `aria-label`s from Transloco on every icon button.
- Cards become `<a>` or `<button>` elements, or get `role="button"`, `tabindex="0"` and Enter/Space handling.
- The axe gate from U0.

**Acceptance:** axe reports zero serious or critical issues on every `/home` route on both Playwright projects. Every action can be reached with Tab and triggered with Enter.

**What was built (2026-12-16):**
- **Seeded e2e data.** `e2e/seed.ts` serves rows from the mocked Supabase REST API. The app's own sign-in sync pulls them into the local database, so no data is entered through the UI. The rows are:
  - two categories and five ingredients;
  - an expired item below its restock level, one expiring in two days, one with a barcode, and one with no date;
  - a recipe that can be cooked and one that cannot;
  - three planned meals, one of them done.

  Dates are relative to today. `authenticatedPage` still returns `[]` by default, so the other specs are unchanged.
- **The gate first, red.** `e2e/accessibility.spec.ts` runs axe (WCAG 2.0-2.2 A and AA tags) on all ten `/home` screens and on the inventory, ingredient and recipe edit dialogs. It runs in both themes, with reduced motion, after animations finish. It fails on serious or critical issues and lists each element. Before scanning, it checks that a seeded item is on screen, so it never scans an empty page. The cart and the shopping list are scanned with an item ticked off.
  - **Projects.** It runs on `chromium` (Desktop Chrome) and on a new `mobile` project (Pixel 7). `mobile` runs only this spec; the phone layout specs already set their own viewport.
  - **First run, on the unfixed code.** It failed on every project:
    - unnamed edit and delete buttons on every card (24 on the seeded data);
    - the meal plan's unnamed meal menus;
    - unlabelled shopping-list checkboxes;
    - the sync button, which held a spinner (a progress bar without a name, nested in a button);
    - text faded with opacity on the meal plan: days outside the month, done meals and their servings, in both themes.

    The earlier empty-data probe had found only the faded days.
- **Cards.** The inventory, ingredient and recipe cards were `div (click)` elements. Each card's title is now a real `<button>` (`.list-card__open`) whose `::after` covers the card, chips included, so a click on a chip or the padding still opens it. The edit and delete buttons sit above that layer.
  - **Tooltip chips.** On devices that can hover, the expiry and barcode chips also sit above it, so their tooltips show. A click on one of them does not open the card on a desktop. On a touch screen, a tap on them opens the card.
  - **Why not `role="button"` on the card.** The plan's option of a focusable card wrapper would nest the edit and delete buttons inside a button, which axe reports as `nested-interactive` (serious).
  - **Names.** Edit and delete are named after the item ("Edit Tomatoes"; in Italian, "Modifica Tomatoes"). Recipe images are decorative (`alt=""`), since the title names the recipe.
- **Meal plan.**
  - **Meals.** A planned meal's name is its button, with the same covering layer. Its menu button is named "Actions for <meal>".
  - **Empty slots.** Each one is a `<button>` named with the full date ("Add Breakfast on Wednesday, December 16"), from the locale adapter.
    - **Not in the Tab order** (`tabindex="-1"`). The month grid has up to 168 of them, which put more than a hundred Tab presses between the toolbar and the navigation.
    - **Keyboard path.** Keyboard users add a meal with the toolbar's "Add Meal", whose dialog asks for the day. Mouse users and screen readers (browse mode) can still use the slots.
    - **Week and agenda views.** Each day's "Add meal" button stays in the Tab order: there are seven.
  - **Focus.** Controls that appear on hover also appear on keyboard focus.
  - **Done meals.** They show a check icon.
- **Cart.** Items are native buttons with `role="checkbox"` and `aria-checked`, so Space and Enter tick them off.
  - **Keyboard.** Focus follows an item when it moves to "Bought".
  - **Click or tap.** Focus does not follow. Focusing the card in "Bought" would scroll the page away from the list.
- **Shopping list.** The checkboxes are named after the ingredient.
- **Voice overlay.** It is a labelled modal dialog.
  - **Focus.** `cdkTrapFocus` keeps Tab inside it, starts focus on "Stop listening" and returns focus on close.
  - **Escape.** It closes the overlay, after first closing a tooltip that keyboard focus opened.
  - **Clicks.** Only a click on the backdrop closes it, so the panel no longer needs `stopPropagation`.
- **Sync button.** While syncing, it spins the sync icon (not with reduced motion) instead of nesting a spinner. Its label already says "Syncing".
- **Contrast.** Days outside the month, done meals, bought cart items and ticked shopping-list items are muted by colour (`text-muted`), not opacity. The [Verified] contrast items above (the sync icon, the navigation labels, the expiry chips and links) were fixed by U3, U1 and U9; axe found none of them with seeded data.
- **Lint.** `click-events-have-key-events` and `interactive-supports-focus` are errors again, at their `templateAccessibility` default (they were warnings). Template warnings went from 26 to 0. The voice overlay's backdrop click is the one exception, with an inline disable: Escape covers it.
- **Tests.**
  - **Keyboard e2e.** `e2e/keyboard.spec.ts` presses Tab from the top of the page to reach:
    - each list card, then Enter opens its dialog;
    - "Edit Tomatoes", then the next Tab is "Delete Tomatoes";
    - a planned meal (Enter opens it) and its actions button (Enter opens the menu);
    - the month grid's "Add Meal" within 30 presses, with the empty slots out of the order (a mouse click on one still opens the add dialog);
    - a cart item, then Space ticks it off with focus kept;
    - the voice overlay, using a stand-in for speech recognition: focus starts on "Stop listening", Tab stays inside, and Escape closes it and returns focus to the microphone button.
  - **Pointer e2e.** `e2e/cards.spec.ts` clicks (desktop) and taps (390 px) a chip and the padding of each kind of card, at a point on screen as a user would, and expects the dialog. It failed before the layer was raised above Material's chips.
  - **Unit.** The cart's checkbox semantics and focus (keyboard and pointer), the overlay's dialog role, Escape, backdrop click and focus, and the meal plan's day labels in English and Italian.
  - **Mutation checks.** Removing one `aria-label` from the recipe dialog fails the gate with `button-name`. Removing the cart's focus call fails its unit test. Lowering the card layer under the chips fails the pointer test.
  - **Totals.** Unit: 969 tests in 75 files; coverage is statements 84.57%, branches 75.8%, functions 84.49%, lines 85.1%. Playwright: 106 passed, 1 skipped (the 84 before, plus 8 axe, 8 keyboard and 6 pointer tests). Lint: 0 errors, 175 warnings (was 201). The production build's initial total is 1.43 MB, as before.

**Not done here:**
- **A manual screen-reader pass** (F9). axe checks names, roles and contrast. It does not check reading order or announcements.
- ~~**Headings.**~~ Done 2026-12-22. Every `/home` screen has one `h1` and skips no level, checked in `e2e/accessibility.spec.ts`. The meal plan, Meal of the Day and Settings name themselves in a visually hidden `h1`, since their layout does not repeat the page name.
- ~~**Auth screens.**~~ Scanned since 2026-12-22, in both themes; axe found nothing.
- **Profile (found 2026-12-22).** The scan's marker for this page matched "We couldn't load your profile", so only the error state had been checked. The seed now serves a profile row, and the real page passes.
- **Duplicate tab stops.** A card's title button and its edit button do the same thing, so keyboard users pass two stops per card. The edit button stays, for pointer users who look for it.
- ~~**Month grid by keyboard.**~~ Done 2026-12-22. The grid is one Tab stop, on today. Arrow keys, Home, End, Page Up and Page Down move between days and months, as in the datepicker, and Enter plans a meal on the day. Planned meals keep their own Tab stops.
- **Found here, fixed after U8: lists did not refresh after a sync.** The seeding spike showed it. After the first sync pulled a row, the header said "Last synced just now", but the open list still showed the old rows until the next navigation. On a new device the first screen looked empty until you moved away and back. Fixed under A1: the sync now emits a data event for each table it changes.

### U9. Colour palette and tokens - P1, Local

**Status: Done 2026-11-18.** See "What was built" at the end of this item.

**Decision (owner, 2026-11-18):** the problem is the colour combination. The owner wants a darker, VS Code-like style. Part 2 below records the chosen direction. The earlier candidates (Terracotta, Sage, Ink) were not chosen.

This item has two halves:
- **Token consolidation**, which is needed whatever palette is used;
- **the new colour values**, which follow the chosen direction.

**[Verified] What is wrong today**
- **Several unrelated colour sources:**
  - the Material 3 theme generated from `mat.$orange-palette` and `mat.$rose-palette` (`styles.scss:11-26`);
  - a hand-written token set (`--color-primary: #e64a19` and others, `styles.scss:60-78`) that does not match the Material output;
  - Material 2 hex values hard-coded in components (`#ff9800`, `#4caf50`, `#2196f3`, `#f44336`);
  - a blue-to-purple template gradient (`#667eea` → `#764ba2`) on login, register, forgot password and the profile avatar;
  - `theme_color: #1976d2` (Material blue) in `manifest.webmanifest`, while `index.html` says `#e64a19`;
  - green `#43a047` in the export and print output (`export.service.ts`).
- **Four primaries on one screen.** Pixels sampled from the 390 px inventory screens show:
  - the page title at `#ed5525`;
  - the toolbar as a gradient from `#c5511e` to `#e24b1a`;
  - the Save button at `#964900` (Material's orange tone 40);
  - the add FAB at `#ffdcc7`.

  Cards are pink (`#fef1ec`, a Material surface tint) on a cream page (`#fffaf4`).
- **Saturated colour everywhere, so nothing stands out.** The toolbar, titles, calendar header, active tab, FABs and the sync icon are all orange, which is also the cause of the invisible sync icon (U3).
- **Expiry status looks like the brand.** The brand orange is 14° of hue from the "expired" red and 25° from the "soon" amber. Expiry is the app's most important signal, and it cannot be told apart from decoration.
- **Light-theme contrast failures, measured against the hand-written tokens:**
  - the `.expiry-warning` chip text (`#f59f00` on a 15% amber tint over the cream page) is about 2:1, against the 4.5:1 required for small text;
  - primary-coloured small links on the login card ("Forgot password?", "Sign up": `#e64a19` on `#fef1ec`) are 3.55:1;
  - page titles in primary (`#e64a19` on `#fffaf4`) are 3.78:1, which passes only because they are large text.

  The dark theme passes.
- **Hard-coded colours.** A heuristic count found 108 hex values in 21 component stylesheets (246 including `rgba()` shadows and tints), and 16 in `.ts` files, in `app.component.ts` and `export.service.ts`. Nutrition macros use Material 2 hex values directly (`nutrition-dashboard.component.scss:23-66`).

**Fix, part 1 - token consolidation (any palette):**
- **One source.** Generate the Material 3 palettes with `ng generate @angular/material:theme-color` (installed version 21.2.14). Use a blue primary seed and a neutral grey `neutralColor` seed, so that surfaces come out grey rather than tinted by the primary.
  - A seed scheme alone gives a pale primary with dark text in the dark theme. So pin the exact values with `mat.theme-overrides(...)`: `primary`, `on-primary`, `surface`, the `surface-container-*` steps, `outline` and `outline-variant`.
  - Switch `styles.scss` from `mat.all-component-themes` and `define-theme` to `mat.theme`, so that every component reads the `--mat-sys-*` variables.
  - Derive every custom token from those variables instead of keeping a parallel hex set.
- **Semantic tokens** for everything that is not a Material role:
  - `--pp-status-expired`, `--pp-status-soon` and `--pp-status-ok`, each with a container and an on-container colour;
  - `--pp-macro-{calories,protein,carbs,fat}`;
  - `--pp-meal-{breakfast,lunch,dinner,snack}`, if the meal types get colours.
- **Neutral surfaces.** The toolbar and navigation use surface colours. Brand colour is kept for primary actions, the active navigation item and focus. Status colours are kept for status. No page or toolbar gradients.
- **Status never relies on hue alone.** Expiry chips carry an icon and text ("Expired", "2 days"). An item that is fine gets no coloured chip.
- **No raw colours in components.** `scripts/check-theme.mjs` (run by `npm run lint`) fails on raw colours in any stylesheet. The auth pages, `index.html` and the manifest use the same values. The export's print CSS uses a light-only copy (`PRINT_COLORS`), hand-copied from the tokens.

**Fix, part 2 - the new palette: a VS Code-style dark theme.**

This is a style in the spirit of VS Code's dark theme, not a copy of its theme file. The values below were chosen and checked here.

The look:
- dark by default;
- neutral charcoal greys with no hue tint;
- a slightly darker bar for the toolbar and navigation;
- 1 px borders instead of shadows;
- one blue accent, used only for primary actions, links, focus and the active navigation item;
- small radii (4-6 px).

The light theme stays as a secondary option, with the same structure.

| Role | Dark (default) | Light |
| --- | --- | --- |
| Page / editor surface | `#1f1f1f` | `#ffffff` |
| Cards, sheets (`surface-container`) | `#252526` | `#f8f8f8` |
| Toolbar, navigation, status bar | `#181818` | `#f8f8f8` |
| Borders (`outline-variant`) | `#2b2b2b` | `#e5e5e5` |
| Text | `#cccccc` | `#3b3b3b` |
| Secondary text | `#9d9d9d` | `#616161` |
| Primary button (white text) | `#0067b8` | `#005fb8` |
| Links, primary text | `#4daafc` | `#005fb8` |
| Focus ring | `#0078d4` | `#005fb8` |
| Active navigation item | `#ffffff` on `#04395e` | `#005fb8` on `#e1ecf8` |
| Status "soon" (text on container) | `#e2c08d` on `#3a2f12` | `#6b4a00` on `#fff1c2` |
| Status "expired" and low stock | `#f48771` on `#3d1a17` | `#a1260d` on `#fde7e3` |
| Macros: calories, protein, carbs, fat | `#d7ba7d`, `#c586c0`, `#4ec9b0`, `#ce9178` | `#795e26`, `#af00db`, `#267f99`, `#b0561c` |

The macro colours follow a code-editor syntax palette (gold, purple, teal, rust), which fits the style.

Checked 2026-11-18 against both themes:
- every text pair is at least 5.27:1, against the 4.5:1 required;
- the macro bars and focus ring are at least 3.64:1, against the 3:1 required for non-text;
- the brand blue is 161°-170° of hue from both status colours.

The VS Code blue `#0078d4` as a button fill gives white text only 4.53:1, so buttons use `#0067b8` (5.78:1) and `#0078d4` is kept for focus. The fat colour is close in hue to "expired". It is accepted because the two never appear on the same screen.

Changes that come with the dark default:
- **Theme default.** `ThemeService` falls back to `'light'` (`theme.service.ts:5`). It becomes `'dark'` when nothing is stored, and a stored choice is kept. An inline script in `index.html` sets the `dark-theme` class before Angular boots, so the page does not flash light first.
- **Single-valued colours take the dark values.** These are `<meta name="theme-color">` in `index.html` (today `#e64a19`), and `theme_color` and `background_color` in `manifest.webmanifest` (today `#1976d2` and `#ffffff`): all three become `#181818`.
- **The export and print output stays light.** It is paper, so it uses the light values.
- **The auth pages lose their purple gradient** and use the same surfaces as the rest of the app.

**Order.** Do part 1 before the U0 primitives, so that they are built on tokens and not recoloured twice. Part 2 then sets the seeds, overrides and semantic token values above, and can land in the same change as part 1.

**Acceptance:**
- No hex or `rgb()` values remain in component styles outside the token file (`scripts/check-theme.mjs` passes).
- The manifest, `theme-color`, the auth pages and the export use the same palette.
- A unit test checks every documented token pair against 4.5:1 in both themes. Axe reports text over gradients and translucent tints as "incomplete" rather than as a violation, so it cannot be the only check.
- Expiry chips are distinguishable in a greyscale screenshot.
- A first visit with no stored theme renders dark from the first paint, and a stored light choice is kept.

**What was built (2026-11-18):**
- **Tokens.**
  - `src/styles/_tokens.scss` holds 40 tokens, each with a light and a dark value. They are emitted as `--pp-*` once per theme: dark on `html`, light on `html.light-theme`.
  - The tokens do not use `light-dark()`. Angular 22's supported browsers go down to Safari/iOS 17 and Chrome 119, and `light-dark()` needs Safari 17.5 and Chrome 123. The check script rejects it.
  - `src/styles/_theme-colors.scss` was generated by the schematic (primary `#0067b8`, neutral grey `#7a7a7a`).
  - `styles.scss` calls `mat.theme` once per theme, pins every Material system colour role to a token with `mat.theme-overrides`, and pins the filled button and FAB to the solid blue.
  - The progress-bar track is set to `border-strong`. Material's default track role equals the card colour here, which made the track invisible.
  - The old `--color-*`, `--primary-color` and related variables are kept as aliases of the tokens.
- **Values.** They match the table above. Three tokens were added during the build:
  - `status-ok` (`#2e6b30` on `#e3f1e3` / `#89d185` on `#1d3320`) and `info` (`#005fb8` / `#75beff`) cover existing success and info messages;
  - `on-accent-text` (`#ffffff` / `#0b1a2a`) is Material's text on the light-blue dark primary.
- **Dark default.**
  - `ThemeService` falls back to dark and sets both `dark-theme` and `light-theme` classes.
  - The stylesheet is dark unless `light-theme` is present.
  - A one-line boot script in `index.html` applies a stored light choice before first paint; its hash was added to the CSP in `vercel.json`.
  - The `theme-color` meta, the manifest and `ThemeService` share the `bar` values. The theme check fails if they drift.
- **Component sweep.**
  - All 25 component stylesheets were moved to tokens, and every `:host-context(.dark-theme)` colour block was deleted.
  - Toolbar and navigation use the neutral bar. Cards are flat with 1 px borders. Gradients are gone, including the purple auth background.
  - Export and print use the light values (`PRINT_COLORS` in `export.service.ts`).
- **Status chips.** Expiry chips show an icon and words ("Expired", "Today", "1 day", "N days", in en and it). Items that are fine get a neutral chip with the date.
- **Bugs fixed along the way:**
  - the old `--mdc-chip-*` and `--mdc-snackbar-*` overrides were never read by Material 21, so expiry chip tints and coloured snackbars never showed;
  - four variables (`--background-color`, `--hover-color`, `--border-color`, `--accent-color`) were used but never defined, which left the meal-plan calendar cells transparent;
  - the expiry day count compared UTC midnight with the current time and rounded down, so an item due in 2 days showed "1 day". The chip, the expiry filter and the "expiring soon" stat now share `daysUntilExpiry()`, which counts local calendar days.
  - **Behaviour change:** an item due today is now "soon" ("Today"), no longer "expired".
- **Checks.** `npm run lint` runs `scripts/check-theme.mjs`, which fails on:
  - raw colours in any stylesheet;
  - undefined custom properties or `--mdc-*` uses;
  - token pairs below 4.5:1 (text) or 3:1 (non-text), in both themes;
  - bar colours that drift between files.
- **Changes beyond colour that came with the style:**
  - the toolbar is 56 px instead of 64 px, with a smaller wordmark and no pulse animation;
  - hover lifts, glass blur and coloured shadows were removed;
  - radii are 3-8 px;
  - every element has a 2 px focus ring in the focus colour.
- **Verification (local; CI has not run on these commits):**
  - `npm run lint` passes, with the theme check.
  - Unit tests: 839, all passing (824 before this pass). Coverage stays above the gate.
  - The production build passes, and the CSP hash matches the built `index.html`.
  - Playwright: 37 passed, 1 skipped.
  - The SQL tests were not run; nothing in this change touches SQL.
  - **Screens inspected in the dev build, in dark and light:**
    - at 390 px: inventory, ingredients, recipes, Meal of the Day, meal plan, weekly shopping list, nutrition (with goals set), cart, settings, profile, login, register and forgot password;
    - overlays at 390 px: the add-item sheet, account menu, select panel and snackbar;
    - at 1280 px: inventory, meal plan, the add-item dialog and the delete confirm.
  - Computed colours (page, bar, card, text, button, expired and soon chips) were sampled in both themes and match the table.
  - Expiry states remain distinguishable in a greyscale screenshot.
  - **Not rendered:** recipe import, barcode and OCR dialogs, voice overlay, diet advice and reports tabs, and nutrition with a logged entry.
- **Not done:**
  - ~~the "Use it up" banner keeps its own day count~~ Fixed 2026-12-15. See "Shared expiry day count" below.
  - text over translucent tints is not machine-checked (axe reports it as incomplete);
  - layout items such as the header stats wrapping beside the title belong to U4.

**Shared expiry day count (2026-12-15).** `src/app/core/utils/expiry.ts` (`daysUntilExpiry`, `toLocalDateString`) is now the only place that counts days to expiry. It reads `YYYY-MM-DD` as a local date and counts calendar days, and it is used by:
- the inventory chip, filter and stat;
- the "Use it up" banner (`DietAdviceService.getUseItUpSuggestions`);
- Meal of the Day scoring.

The banner had two problems, both fixed:
- **Off-by-one.** It showed "(1d)" for an item due in 2 days. It also chose "today" from the UTC date, which is wrong late in the evening.
- **Missing names.** The add-item dialog stores a typed name as the ingredient id without creating an ingredient row, so the banner's DB join found no name. It now falls back to the id, as the inventory list does.

The banner now uses the same wording as the inventory chips ("Spinach · 2 days", "Milk · Today").

## Roadmap

1. **Phase 0: unblock** (days)
   - B1: CI green.
   - B2: sign-in restored, plus hardening.
   - B4: reset-password page.
   - B9: hygiene quick wins.
   - ~~B10: Meal of the Day link~~ Done 2026-12-15.
2. **Phase 1: data correctness**
   - A3: Supabase as code, starting from the live schema.
   - B8: single schema source of truth.
   - B3 minimum fixes: soft deletes, per-table cursor, pagination, sync on sign-in.
   - B6: delete-account function.
   - B7: storage fallback decision.
3. **Phase 2: sharing**
   - A2: household ownership model with RPCs and RLS tests.
   - B5 fixes.
   - F1: invitation inbox.
   - A4: `send-invitation`.
4. **Phase 3: platform**
   - A1: full sync redesign, including nutrition sync.
   - A6: `DbService` split and debounced persistence.
   - A7: headers and observability.
   - A4: `recipe-proxy`.
   - A5: staging project and PR flow.
5. **Phase 4: UX refactor** (Local; can run in parallel with Phases 1-3, since it touches no sync or schema code)
   - U0 tests first: the mobile Playwright project, the navigation e2e and the axe baseline.
   - ~~U9: colour token consolidation and the VS Code-style dark palette~~ Done 2026-11-18.
   - U1 shell, once the owner picks the primary navigation destinations.
   - U2 and U4: page header, empty state, filter bar, FAB menu.
   - U3, U5, U6.
   - ~~U7 i18n sweep~~ Done 2026-12-16.
   - ~~U8 accessibility~~ Done 2026-12-16. ~~The rail from 600 px~~ Done 2026-12-16. ~~`AppShellComponent`~~ Done 2026-12-22.
6. **Phase 5: features**
   - F2 to F10, in table order, unless product priorities say otherwise. F2, F6 and F9 build on U3, U2 and U8.

## Test Strategy And Coverage

- Unit suite: 1,507 tests in 106 spec files (2026-12-23), run in CI on every pull request. The latest `npm run test:coverage` measured:

  | Metric | Coverage |
  | --- | --- |
  | Statements | 93.42% |
  | Branches | 88.14% |
  | Functions | 93.68% |
  | Lines | 94.08% |

  The gate in `vitest.config.mts` is now at the 80% stage on all four. The next stage is 90%; only the branches are still below it.
- The unit tests run in the Los Angeles time zone unless `TZ` is set. CI runs in UTC, where reading a bare date as UTC midnight looks right; it is the day before anywhere west of Greenwich. The suite also passes in `Pacific/Auckland`.
- SQL: `scripts/test-supabase-sql.sh` runs 34 RLS and function checks for migration 004 on three schema starting points, in CI.
- Raising the five files that were lowest found these bugs, now fixed:
  - a new ingredient that was given nutrition before it was saved was never created, although the form closed as if it was;
  - nutrition typed by hand could not be saved (the "Manual" tab had no Save button), and search results could not be chosen by keyboard;
  - west of Greenwich the weekly nutrition report covered the wrong seven days, and expiry reminders started a day early.
- The next round (2026-12-23: recipe import, voice, diet advice, image recognition, notifications and the sign-in links) found these, now fixed:
  - **the first start stayed blank** until the browser's question about notifications was answered, and expiry checks never ran for anyone who signed in after the app had started;
  - notices said "null expires on" for items without an ingredient, and counted as sent when they were not shown;
  - **recipe import** saved "3 eggs" or "400g pasta" as 1 piece of an ingredient with that whole name, matched lines to unrelated ingredients, and stopped after a successful fetch;
  - **voice:** "add ingredient" failed, a search was announced but not applied, and help went to the console;
  - diet advice compared a whole recipe with one person's day, gave tips about goals that are not set, and did not appear until a reload after the first goals were set; its bars and those of the "Today" tab had no name for a screen reader;
  - a photo taken while the recognition model was loading failed, and broccoli was "not food";
  - **sign-in through Google, GitHub or a confirmed email never created a profile row**, and saving the profile then said "saved" without saving; "Signed in successfully" came back with every return to the tab; a cancelled sign-in was not explained; a link that no longer works left its tokens in the address of the login page; the page asked for was forgotten.
- Lowest-covered files, next in line:

  | File | Statement coverage |
  | --- | --- |
  | `weekly-shopping-list.component.ts` | 76% |
  | `nutrition-dashboard.component.ts` | 81% |
  | `db.service.ts` | 81% |
  | `receipt-import.dialog.ts` | 83% |
  | `recipe-list.component.ts` | 85% |
  | `migration.service.ts` | 85% |

  `supabase/functions/recipe-proxy/validate.ts` shows 46% here because the app now uses part of it. Its own tests run in Deno.

- Add tests where current mocks hide real failures:
  - **sync:** two-device scenarios against a local Supabase stack (B3 is covered with mocks and real SQLite so far);
  - **RLS:** done for 004 with an auth shim on plain PostgreSQL; a full local Supabase stack remains (A3);
  - ~~auth flows in Playwright: OAuth callback, recovery link, sign-out~~ done in `e2e/sign-in-links.spec.ts` with a simulated server. A run against a real Supabase project remains.
- Replace route-level Playwright smoke checks with UI assertions for:
  - save;
  - product lookup;
  - the scanner;
  - OCR;
  - the persistence fallback;
  - permissions;
  - household isolation.
- UX (Part 5):
  - a `mobile` Playwright project next to Desktop Chrome;
  - a navigation e2e that clicks every nav item and header action and asserts where it lands (closes the gap that let B10 through);
  - `@axe-core/playwright` on every `/home` route;
  - an Italian-session check that no English literals remain.
- Keep `TEST_MATRIX.md` current, so that every production file maps to a Vitest spec and a Playwright workflow.
- Targets: 80%, then 90% on all four metrics.

## Acceptance Gate

The project is release-ready when all of the following hold:

1. CI is green on `main` and is a required check.
2. All supported sign-in methods, password reset, and sign-out work on production.
3. Two-device sync tests pass for deletes, skew, partial failure, and more than 1000 rows.
4. RLS tests pass for every table and role.
5. A household can be created, joined, and shared end to end.
6. Account deletion removes all server data and the auth user.
7. The live schema matches the committed migrations.
8. Vitest reaches 90% on all four metrics.
9. The production bundle contains no secret keys. The publishable anon key is expected.
10. On a phone viewport, every feature is reachable from visible navigation, and every header action lands where it says.
11. Axe reports no serious or critical issues on any `/home` route, and an Italian session shows no English UI text.
12. Every colour comes from the theme tokens, and every documented text pair meets 4.5:1 in both themes.

## Verification Commands

```text
npm run lint            # ESLint, then scripts/check-theme.mjs
npm run test:coverage
npm run build
npm run e2e
node --test supabase/functions/recipe-proxy/validate.test.ts
PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres ./scripts/test-supabase-sql.sh
```

## Appendix - Completed Work (Summary)

- Environment files hold placeholders. Supabase values are generated at build time, and keys were rotated on 2026-08-27.
- Typed, user-scoped `DbService` methods replace all component SQL, and dynamic SQL identifiers are allowlisted.
- User-scoped barcode uniqueness has migration and isolation tests.
- Error handling and subscription cleanup were audited, and failure paths are tested.
- Recipe URL validation rejects private and local network targets, and a proxy privacy notice is shown.
- Every component, dialog, and service has a co-located spec, and the coverage gate was raised to the 70% stage.
- Dialog Save buttons are disabled until required input is valid.
- Fixes for Vercel build and deploy: the `idb` type import, Node 26 engines, and environment variables scoped to every target.

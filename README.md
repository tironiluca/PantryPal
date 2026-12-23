# PantryPal

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/tironiluca/PantryPal/badge)](https://scorecard.dev/viewer/?uri=github.com/tironiluca/PantryPal)

An offline-first pantry, recipe, meal-planning and nutrition PWA built with Angular 22. Data lives in a local SQLite database (sql.js, persisted to OPFS or IndexedDB) and syncs to Supabase, which also provides authentication and household sharing.

## Quick start

```bash
cp .env.example .env   # fill in SUPABASE_URL and SUPABASE_ANON_KEY
npm ci
npm start
```

Open http://localhost:4200.

- `npm ci` copies `sql-wasm.wasm` into `src/assets/` through the `postinstall` script.
- `npm start` and `npm run build` generate `src/environments/*.ts` from `SUPABASE_URL` and `SUPABASE_ANON_KEY`. The anon (publishable) key is meant to be public; never use the service-role key here.
- The committed environment files contain placeholders. Regenerating them locally changes tracked files, so don't commit those changes.

## Grocery receipt import

From **Inventory → Add → Import receipt**, upload a digital receipt PDF, JPEG,
PNG, WebP or text file, or paste receipt text. PantryPal reads PDF text locally
and uses OCR for scanned pages. Files are limited to 10 MB and PDFs to 12 pages.
On Android, install the PantryPal PWA, then share a supported receipt file from
Esselunga or another app to PantryPal. On platforms without Web Share Target
support (including iOS), save the file first and use the inventory importer.
Link-only shares are not fetched. Shared files are consumed once from temporary
browser storage; abandoned entries expire after 15 minutes and are removed
when the inbox is next accessed.

Review and correct the product names, quantities and units before adding the
new stock batches. Existing batches are preserved; expiry and location are
unset. Receipt images, raw text and prices are not stored in inventory. SHA-256
fingerprints of the source file and normalized full receipt text prevent repeat
imports into the same account, including after normal inventory sync and soft
deletion. Keep the receipt date/reference in its text so identical shopping
lists can be distinguished. Older imports without fingerprints, materially
different OCR results, and simultaneous imports on unsynced devices may not be
recognized as duplicates. No Esselunga credentials or account connection are
required.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm start` | Dev server |
| `npm run build` | Production build into `dist/pantrypal` |
| `npm run test:coverage` | Vitest unit tests with the coverage gate from `vitest.config.mts` |
| `npm run e2e` | Playwright end-to-end tests (starts the dev server) |
| `npm run format` / `format:check` | Prettier |

Set `PLAYWRIGHT_CHROMIUM_PATH` to use an already-installed Chromium for `npm run e2e` instead of downloading one.

## CI and deployment

- `.github/workflows/ci.yml` installs from `package-lock.json`, then runs unit tests with coverage, the production build and Playwright. Without repository secrets it uses placeholder Supabase values, which is enough for the build and the mocked tests.
- Vercel deploys `main` to production and supplies the real `SUPABASE_URL`/`SUPABASE_ANON_KEY`. Only branches named `preview/…` get a preview (`git.deploymentEnabled` in `vercel.json`), because every preview counts towards the plan's daily number of deployments, and a production deploy is refused once that is used up. If your production branch has another name, change `main` there, or nothing is deployed.
- GitHub Pages builds the same app at [tironiluca.github.io/PantryPal/](https://tironiluca.github.io/PantryPal/) via `.github/workflows/pages.yml`; pull requests validate the bundle, and pushes to `main` (or manual runs on `main`) publish it.
- Commit `package-lock.json` whenever dependencies change; CI uses `npm ci`.

### GitHub Pages setup

1. In repository **Settings → Pages**, select **GitHub Actions** as the build and deployment source.
2. In **Settings → Secrets and variables → Actions → Repository secrets**, set:
   - `PROD_SUPABASE_URL`: the production Supabase project HTTPS URL.
   - `PROD_SUPABASE_ANON_KEY`: the publishable or legacy anon key only. **Never** use a service-role or secret key. The frontend is public. These are also used by the existing auth smoke workflow.
3. In the production Supabase **Authentication → URL Configuration**, add the following allowed redirect URLs (keep the existing Vercel URLs and Site URL):
   - `https://tironiluca.github.io/PantryPal/home` (OAuth)
   - `https://tironiluca.github.io/PantryPal/auth/reset-password` (password recovery)
   - `https://tironiluca.github.io/PantryPal/auth/login` (email confirmation)
4. Run **Actions → GitHub Pages → Run workflow** on `main` to deploy immediately; future pushes deploy automatically.

Pages uses a subdirectory base href, relative asset URLs, and an Angular index copy as `404.html` so direct navigation and auth callback links work (the HTTP status for a cold deep link is still 404). Vercel's build path and deployment are unchanged. GitHub Pages cannot apply the custom response headers in `vercel.json`; browser storage and service-worker caches are also separate from Vercel by origin. Use Vercel if its additional response headers are required.

## Contributing

Contributions are welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md) and the issues labelled
[`good first issue`](https://github.com/tironiluca/PantryPal/labels/good%20first%20issue) or
[`help wanted`](https://github.com/tironiluca/PantryPal/labels/help%20wanted). For questions see [SUPPORT.md](SUPPORT.md), and report
vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Notes

- Recipe import fetches pages through third-party CORS proxies, which can log the requested URL. Don't import private or authenticated URLs. See `IMPLEMENTATION_PLAN.md` (A4) for the planned first-party proxy.
- Supabase schema, policies and setup steps: `supabase/migrations/` and `SUPABASE_SETUP.md`.
- Work in progress and known issues: `IMPLEMENTATION_PLAN.md`. Test ownership: `TEST_MATRIX.md`.

# Contributing to PantryPal

Thanks for helping. This page covers how to get set up, what a change needs and how it gets merged.

## Before you start

- Pick an [open issue](https://github.com/tironiluca/PantryPal/issues). New here? Issues labelled
  [`good first issue`](https://github.com/tironiluca/PantryPal/labels/good%20first%20issue) are small and self-contained, and
  [`help wanted`](https://github.com/tironiluca/PantryPal/labels/help%20wanted) marks the others that are free to take. Say in the
  issue that you are taking one.
- For anything else, open an issue first and describe what you want to change. An idea you are unsure
  about can start in [Discussions](https://github.com/tironiluca/PantryPal/discussions).
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) has the status of each part, the known issues and what
  is planned.
- Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
- Security problems are not reported in issues: see [SECURITY.md](SECURITY.md).

## Set up

You need Node.js 26. You don't need a Supabase account to build the app or run the tests, because they
mock every Supabase call. Fork the repository, clone your fork, and create a `.env` file with these
placeholder values:

```
SUPABASE_URL=https://ci-placeholder.supabase.co
SUPABASE_ANON_KEY=ci-placeholder-anon-key
```

Then:

```bash
npm ci
npm start    # http://localhost:4200
```

To sign in for real you need your own Supabase project: follow [SUPABASE_SETUP.md](SUPABASE_SETUP.md) and
put its values in `.env`. Never use the service-role key here.

`npm start` and `npm run build` rewrite the files in `src/environments/`. Please don't commit those changes.

## Run the checks

These are the checks CI runs on every pull request:

```bash
npm run lint
npm run test:coverage -- --watch=false
npm run build
npx playwright install chromium    # first time only
npm run e2e
```

CI also tests the SQL migrations. You only need this if you change something under `supabase/`: with a
local PostgreSQL and the usual `PG*` variables set, run `./scripts/test-supabase-sql.sh`. It creates and
drops its own `pantrypal_sql_test_*` databases.

## Making a change

- **Branch** from `main`, named `type/short-description` for what it does, such as `fix/42-pdf-fonts`. The
  type is `feature`, `fix`, `docs`, `ci`, `chore`, `refactor`, `test`, `perf` or `security`, or `preview` for one
  that Vercel should build. The *Branch name* check refuses anything else. Choose the name before you open
  the pull request, because renaming its branch closes it.
- **One concern** per pull request.
- **Text**: every text a user sees is a translation key, with the same key in every file under
  `src/assets/i18n/`. `npm run lint` fails on a missing key or on plain text in a template.
- **Colours** come from the tokens in `src/styles/_tokens.scss`, in both the light and the dark theme.
  `npm run lint` fails on a raw colour value.
- **Accessibility**: everything works with the keyboard, and every icon-only button has a name. The
  end-to-end tests scan the screens with axe.
- **Phones first**: check your screen at 390 px wide as well as on a desktop.
- **Database**: talk about it in an issue first. A change goes in a new file under `supabase/migrations/`,
  with a test under `supabase/tests/`.
- **Tests**: add or update them with the change. The coverage limits are in `vitest.config.mts`. If you
  add a test file, add it to [TEST_MATRIX.md](TEST_MATRIX.md).
- **Style**: run Prettier on the files you changed (`npx prettier --write <file>`).

## Pull requests

Open them against `main` and fill in the template. Tick only the checks you actually ran. A pull request
is merged when every check is green; if `main` moves in the meantime, merge it into your branch and let
the checks run again. Merging a pull request deploys it to production.

## Licence

By contributing you agree that your contribution is licensed under the project's [MIT licence](LICENSE).

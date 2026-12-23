# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Report it privately through GitHub: [open a private report](https://github.com/tironiluca/PantryPal/security/advisories/new),
or choose **Report a vulnerability** on this repository's **Security** tab. Only the maintainers see the report and the discussion that follows. If that button is
not offered, open an issue titled "Security contact" with **no details**, and a maintainer will give you
a private channel.

Please include:

- what an attacker can do, and what they need first (an account, a role, a shared link);
- the steps or the request that shows it, against your own local setup;
- the commit you tested.

Please give us a reasonable time to fix the problem before you disclose anything publicly.

Test only against a setup you run yourself, never against the deployed app or someone else's data.

## Supported versions

There are no release branches. `main` is the only supported version, and fixes land there.

## Scope

Especially welcome:

- one account reading or changing another account's data;
- a household member changing what they may only read, or someone outside a household reading its data;
- the row-level security policies and functions in `supabase/migrations/`;
- the recipe fetcher (`supabase/functions/recipe-proxy`) reaching addresses it should refuse;
- tokens or personal data leaking into logs, errors or requests to other sites.


Out of scope: the hosting platforms themselves (Supabase, Vercel, GitHub), denial of service by volume,
and findings that need a compromised device, administrator account or server.

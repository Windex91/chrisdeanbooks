# Cloudflare management access

This repository uses Cloudflare's existing Git-connected Pages deployment for `christopherdeanbooks`. The live domain is chrisdeanbooks.com; production branch is main.

Owner setup (once): Create an account-scoped Cloudflare API token with Cloudflare Pages Edit and D1 Edit only. These permissions are account-wide for these products; do not grant DNS, billing, global API key or token-management rights. Choose a reasonable expiration and revoke when no longer needed. Store it only in the GitHub Actions environment `cloudflare-website`, as environment secret `CLOUDFLARE_API_TOKEN`. Restrict the environment to the exact `complete-automated-shipping` branch. Do not send token through chat or commit it. GitHub environment restrictions and trusted branch access matter because this repository is public.

Preflight: push a commit on the trusted branch with message containing [cloudflare-preflight]. The workflow uses fixed API operations to verify the project/domain, separate ORDERS D1 bindings, schema status and required configuration presence. Logs contain only selected flags and schema names, never API credentials, raw responses or customer information. No mutation is implemented in this preflight. After results are verified, a separate reviewed, fixed-purpose workflow can apply the additive migration and change the shipping flag; do not expose arbitrary SQL or shell input through workflows. Do not merge or activate before sandbox checkout/fulfilment checks and a rollback plan.

The existing Pages Git integration continues handling code deployment. API access removes the need for an authenticated browser for Pages/D1 operations, not for every external service or financial test. No production change made in this setup.

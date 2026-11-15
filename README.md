# Cider Yard

Tank-first production tracker. Static front end + Cloudflare Pages Functions + D1.

- `public/` — the app (served as-is)
- `functions/api/` — API (`/api/yard`, `/api/tank/:id`)
- `db/schema.sql`, `db/seed.sql` — database definition and the Airtable import (already applied to D1 `cider`)

Volumes are never stored: a batch's volume is the sum of its rows in `movements`; a tank's volume is the sum of its batches.
Push to `main` and Cloudflare redeploys automatically.

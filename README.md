# Signalist India

Signalist India turns a Screener Premium CSV export into an auditable Indian
stock-research workflow. It applies separate transcript-based rules to ordinary
companies and financial businesses, explains each failed gate, and lets the
researcher approve, decline, and annotate candidates.

## Stack

- Next.js App Router on vinext
- Cloudflare Workers
- Cloudflare D1 for screening runs and decisions
- Cloudflare R2 for original CSV uploads
- Drizzle ORM and migrations

## Local development

Requires Node.js 22.13 or newer.

```bash
npm install
npm run local
```

Open `http://localhost:3000`. When the site runs on localhost it automatically
switches to laptop mode:

- CSV files up to 100 MB are evaluated in a background browser worker.
- The original CSV, results, notes, and decisions stay in IndexedDB on this
  browser profile.
- Results are paginated in groups of 100 so full-market exports remain usable.
- Cloudflare D1, R2, request-size, and query-batch limits are bypassed.

Windows users can instead double-click `Start Signalist Local.cmd`. Keep its
terminal window open while using the website and press `Ctrl+C` to stop it.

Local data belongs to the exact browser profile and `localhost:3000` origin.
Clearing that browser's site data removes saved local runs. The audit export
remains the portable backup.

## Cloudflare resources

The application expects these bindings:

- `DB` → D1 database `stock-scout-db`
- `UPLOADS` → R2 bucket `stock-scout-uploads`
- `ASSETS` → vinext static assets
- `IMAGES` → Cloudflare Images binding

Enable R2 for the Cloudflare account before creating the upload bucket:

```bash
npx wrangler r2 bucket create stock-scout-uploads
```

Apply pending database migrations:

```bash
npm run db:migrate:remote
```

## Build and deploy

```bash
npm run build
npx wrangler deploy
```

Or run both steps:

```bash
npm run deploy:cloudflare
```

### Vercel

Vercel builds the vinext application through Nitro. Screening CSVs, results,
notes, and decisions use browser-local IndexedDB on Vercel, so large files are
not uploaded to a server. Upstox chart requests continue to use the hosted API
route.

Connect this repository in Vercel or deploy it with the Vercel CLI. The included
`vercel.json` selects the correct build command and output automatically.

For automatic deployments, connect `foujdars/stock-scout` to the `stock-scout`
Worker under Cloudflare **Settings → Builds**. Use `main` as the production
branch, `/` as the root directory, `npm run build` as the build command, and
`npx wrangler deploy` as the deploy command.

## Database migrations

Update `db/schema.ts`, generate a migration, inspect the SQL, then apply it:

```bash
npm run db:generate
npm run db:migrate:remote
```

The generated SQL files live in `drizzle/`.

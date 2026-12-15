# Inventory Tracking

A localhost dashboard for inventory on hand. It reads a local JSON feed, draws one bubble per warehouse on a US map, and can refresh that feed from Zoho Inventory.

The app does not deploy anywhere. `npm run dev` and `npm run preview` listen on [http://localhost:3001](http://localhost:3001) only.

## Setup on macOS

Use [nvm](https://github.com/nvm-sh/nvm) for Node. Do not install Node with Homebrew.

```bash
nvm install 22
nvm use 22
cp .env.example .env
npm install
npm run dev:all
```

Open [http://localhost:3001](http://localhost:3001).

`npm run dev:all` starts Vite on port 3001 and a sync watcher. The watcher runs the Zoho pull immediately, then again every 10 minutes. If `.env` is not filled in yet, the sync logs an error and the dashboard still opens with the committed example feed.

## Configuration

`.env` is gitignored. Copy `.env.example` and set:

- `ZOHO_INVENTORY_MCP_URL` — Zoho Inventory hosted MCP endpoint
- `ZOHO_ORG_ID` — Zoho organization id

Optional:

- `INVENTORY_FEED_PATH` — where the sync job writes the feed. Default: `public/data/inventory.json` (gitignored).
- `WAREHOUSES_CONFIG` — warehouse list. Default: `config/warehouses.local.json` when that file exists, otherwise `config/warehouses.example.json`.

Real warehouse names, addresses, and coordinates belong in `config/warehouses.local.json` (gitignored). Copy the example file and replace the sample yards. The sync keeps only locations named in that file.

## Data

The dashboard loads `/data/inventory.json`. While that file is missing it falls back to `public/data/inventory.example.json`, which is fake sample data (Example Yard A / Example Yard B). The feed is validated with zod. A bad payload keeps the last good data on screen and the sync pill switches to “Can’t reach data source”. The file is polled every 60 seconds. Refresh does the same request immediately.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite on port 3001 |
| `npm run preview` | Preview the production build on port 3001 |
| `npm run sync` | Pull inventory once and write the feed |
| `npm run sync:watch` | Pull now, then every 10 minutes |
| `npm run dev:all` | Vite plus the sync watcher |
| `npm test` | Parser, scale, and feed unit tests |
| `npm run secrets:check` | Pre-commit scan of staged files |

A pre-commit hook (simple-git-hooks) refuses a commit that stages `.env`, the live feed, a local warehouse file, or a Zoho MCP host. GitHub Actions runs the same history scan plus gitleaks. That workflow does not deploy.

## Dashboards

Routes come from `src/dashboards/registry.tsx`. Each entry is `{ id, title, path, component }`. `/` redirects to `/inventory`. Entries without a component show as “Coming soon” and are not links.

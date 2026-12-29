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
npm run setup
npm run zoho:login
npm run dev:all
```

Open [http://localhost:3001](http://localhost:3001).

`npm install` on Node 24 can skip lifecycle scripts (`esbuild`, `fsevents`, `simple-git-hooks`). The dashboard still runs: Vite loads the esbuild binary from the platform package (`@esbuild/darwin-arm64` or `darwin-x64`), and file watching does not need `fsevents`. If `npm run dev` says the esbuild package could not be found, run `npm rebuild esbuild`.

`npm run setup` installs the pre-commit hook by setting `git config core.hooksPath .githooks` and checks that the hook is executable and that esbuild can transform a file. `prepare` runs the same installer when npm does not skip scripts. Run `npm run setup` after every clone if `npm install` printed that it skipped install scripts.

`npm run zoho:login` is a one-time browser sign-in. On macOS it opens the authorization page. Otherwise it prints the URL. After you approve access, the browser shows “Signed in. You can close this window.” and the terminal says credentials were saved. The callback server on `127.0.0.1:33418` closes and the command exits. Tokens are stored in `.zoho-auth.json` (gitignored, mode 600).

If the authorization server does not support dynamic client registration, create a client in the Zoho API Console with redirect `http://127.0.0.1:33418/callback`, then set `ZOHO_CLIENT_ID` and `ZOHO_CLIENT_SECRET` in `.env` and run `npm run zoho:login` again.

To stop the Zoho sync, set `ZOHO_SYNC_DISABLED=1` in `.env` (or export `1`, `true`, or `yes`) and restart `npm run dev:all`. `npm run sync` and `npm run sync:watch` then exit without calling Zoho, and the dashboard keeps serving the saved feed. Remove the variable, or set it to anything else, and restart `npm run dev:all` to turn the sync back on.

`npm run dev:all` starts Vite on port 3001 and a sync watcher. The watcher runs a full batch pull when the local cache is older than 30 minutes, then again every 30 minutes. A fresh cache skips the sync on start. Calls are limited to 50 per minute (`ZOHO_RATE_LIMIT_PER_MIN`) and to a daily budget of 1,800 (`ZOHO_DAILY_BUDGET`). If Zoho answers with code 44 or HTTP 429, sync stops, keeps the last good feed, and the watcher waits at least 15 minutes, then longer if it happens again. Code 45 waits until the next UTC day. The sync refreshes the saved token when it expires. If refresh fails, it prints `Run npm run zoho:login`, marks the feed as an error, and leaves the last good inventory on screen. The dashboard pill then reads “Can’t reach data source”. If `.env` has no real endpoint, sync prints `ZOHO_INVENTORY_MCP_URL not set, copy .env.example to .env`. If the endpoint is set but you have not signed in, it prints `not signed in, run npm run zoho:login`. The dashboard still opens with the committed example feed.

## Configuration

`.env` is gitignored. Copy `.env.example` and set:

- `ZOHO_INVENTORY_MCP_URL` — Zoho Inventory hosted MCP endpoint
- `ZOHO_ORG_ID` — Zoho organization id
- `ZOHO_CLIENT_ID` and `ZOHO_CLIENT_SECRET` — only when dynamic client registration is unavailable

Optional:

- `INVENTORY_FEED_PATH` — where the sync job writes the feed. Default: `public/data/inventory.json` (gitignored).
- `WAREHOUSES_CONFIG` — warehouse list. Default: `config/warehouses.local.json`.
- `ZOHO_SYNC_DISABLED` — set to `1`, `true`, or `yes` to skip the Zoho sync and keep serving the saved feed.

Real warehouse names, addresses, and coordinates belong in `config/warehouses.local.json` (gitignored). Copy `config/warehouses.example.json` and replace the sample yards. `matchNames` are compared case-insensitively, and a trailing ` (Warehouse)` on the Zoho location name is ignored.

If `config/warehouses.local.json` is missing, sync does not substitute the example yards. It prints a warning and keeps every stocked Zoho location under its Zoho name with no coordinates. Those locations show in the map’s “Not mapped” list. A location is skipped only when `ignoreLocations` in that local file names it. The example file shows the field with a made-up name.

Item names in `config/ignore-items.local.json` (`{ "names": ["..."] }`, exact match) are dropped from SKUs, stock, slicers, and counts. Copy `config/ignore-items.example.json`. That file is gitignored with the other `config/*.local.json` files. Do not commit real item names.

Rail items store a section number (115, 136) and a separate base width in inches (`5 1/2"`, `6"`). Base width comes from AREMA Manual 2012, Table 4-3-17, via the A&K catalog: the section code is checked first (`90RA`, `9040`), then the nominal size. Section and Base slicers apply only when the family includes Rail or Transition Rail.

## Data

The dashboard loads `/data/inventory.json`. While that file is missing it falls back to `public/data/inventory.example.json`, which is fake sample data (Example Yard A / Example Yard B). The feed is validated with zod. A bad payload keeps the last good data on screen and the sync pill switches to “Can’t reach data source”. The file is polled every 60 seconds. Refresh does the same request immediately.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run setup` | Install the pre-commit hook and check esbuild |
| `npm run zoho:login` | One-time browser sign-in for the sync job |
| `npm run dev` | Vite on port 3001 |
| `npm run preview` | Preview the production build on port 3001 |
| `npm run sync` | Pull inventory once and write the feed |
| `npm run sync:watch` | Pull when the cache is stale, then every 30 minutes |
| `npm run dev:all` | Vite plus the sync watcher. Vite stays up if the watcher exits |
| `npm test` | Parser, scale, and feed unit tests |
| `npm run secrets:check` | Pre-commit scan of staged files |

The pre-commit hook in `.githooks/pre-commit` refuses a commit that stages `.env`, `.zoho-auth.json`, the live feed, a local warehouse file, a Zoho MCP host, or an access or refresh token. GitHub Actions runs the same history scan plus gitleaks. That workflow does not deploy.

## Dashboards

Routes come from `src/dashboards/registry.tsx`. Each entry is `{ id, title, path, component }`. `/` redirects to `/inventory`. Entries without a component show as “Coming soon” and are not links.

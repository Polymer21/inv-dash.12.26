import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_RATE_PER_MIN,
  RateLimitError,
  cacheIsFresh,
  createTokenBucket,
  detailFromSummary,
  formatProgress,
  isRateLimited,
  planDetailFetches,
} from "./sync-pace.mjs";
import { extractItems, pageHasMore } from "./zoho-response.mjs";

export const ITEM_CACHE_PATH = ".cache-not/zoho-items.local.json";

export function readItemCache(file = path.resolve(ITEM_CACHE_PATH)) {
  if (!fs.existsSync(file)) return { syncedAt: null, watermark: null, items: {} };
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  return {
    syncedAt: parsed.syncedAt ?? null,
    watermark: parsed.watermark ?? null,
    items: parsed.items && typeof parsed.items === "object" ? parsed.items : {},
  };
}

export function writeItemCache(file, cache) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(cache)}\n`);
  fs.renameSync(temporary, file);
}

export { cacheIsFresh };

async function mapPool(items, limit, worker, shouldStop = () => false) {
  const results = [];
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      if (shouldStop()) return;
      const current = cursor;
      cursor += 1;
      results.push(await worker(items[current], current));
    }
  }
  if (items.length === 0) return results;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

/**
 * List active items, reuse list-row location stock, and detail-fetch only the rest.
 * A rate limit stops the run before any feed or cache write.
 */
export async function runSync({
  listPage,
  getItem,
  ignoreNames = [],
  cache = { syncedAt: null, watermark: null, items: {} },
  perMinute = DEFAULT_RATE_PER_MIN,
  concurrency = 1,
  now = () => new Date(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = () => undefined,
  fullList = false,
}) {
  const startedAt = now().toISOString();
  const bucket = createTokenBucket({
    perMinute,
    now: () => now().getTime(),
    sleep,
  });
  const calls = { list: 0, detail: 0 };
  let halted = false;

  async function limited(fn) {
    let last;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (halted) throw new RateLimitError();
      await bucket.take();
      if (halted) throw new RateLimitError();
      try {
        return await fn();
      } catch (error) {
        if (isRateLimited(error)) {
          halted = true;
          throw new RateLimitError();
        }
        last = error;
        if (attempt === 2) break;
        await sleep(200 * 2 ** attempt);
      }
    }
    throw last;
  }

  const watermark = !fullList && cache?.watermark ? cache.watermark : null;
  const summaries = [];
  let pages = 0;
  for (let page = 1; page <= 100; page += 1) {
    const query = { page, per_page: 200, filter_by: "Status.Active" };
    if (watermark) query.last_modified_time = watermark;
    const payload = await limited(async () => {
      calls.list += 1;
      return listPage(page, query);
    });
    const batch = extractItems(payload);
    pages += 1;
    summaries.push(...batch);
    log(`Listed ${summaries.length} items`);
    if (!pageHasMore(payload) || batch.length === 0) break;
  }

  const plan = planDetailFetches({ summaries, cache: watermark ? cache : { items: {} }, ignoreNames });
  const workers = Math.min(2, Math.max(1, Number(concurrency) || 1));
  let done = 0;
  const fetched = await mapPool(
    plan.pending,
    workers,
    async (summary) => {
      const payload = await limited(async () => {
        calls.detail += 1;
        return getItem(summary);
      });
      const detail = asDetail(summary, payload);
      done += 1;
      if (done === plan.pending.length || done % 25 === 0) log(formatProgress(done, plan.pending.length));
      return detail;
    },
    () => halted,
  );

  const byId = new Map();
  if (watermark) {
    for (const [id, row] of Object.entries(cache.items ?? {})) {
      if (row?.detail) byId.set(id, row.detail);
    }
  }
  const ignored = new Set(ignoreNames.map((name) => String(name).trim()));
  for (const detail of [...plan.ready, ...fetched]) {
    if (!detail?.zohoItemId) continue;
    byId.set(detail.zohoItemId, detail);
  }
  for (const [id, detail] of byId) {
    if (ignored.has(String(detail.name ?? "").trim())) byId.delete(id);
  }

  const nextCache = {
    syncedAt: startedAt,
    watermark: startedAt,
    items: {},
  };
  for (const [id, detail] of byId) {
    nextCache.items[id] = { lastModified: detail.lastModified ?? "", detail };
  }

  return {
    items: [...byId.values()],
    pages,
    seen: watermark ? byId.size : summaries.length,
    listed: summaries.length,
    detailCalls: calls.detail,
    listCalls: calls.list,
    calls,
    cache: nextCache,
  };
}

function asDetail(summary, result) {
  if (result?.zohoItemId && Array.isArray(result.locations)) return result;
  return detailFromGet(summary, result?.item ?? result);
}

export function detailFromGet(summary, item) {
  const locations = item?.locations ?? item?.warehouses ?? [];
  const rows = locations.map((location) => ({
    name: location.location_name ?? location.warehouse_name ?? location.name ?? "",
    onHand: Number(location.location_stock_on_hand ?? location.warehouse_stock_on_hand ?? location.stock_on_hand ?? 0),
    lastModified: location.last_modified_time ?? item.last_modified_time ?? summary.last_modified_time ?? null,
  }));
  return detailFromSummary(
    {
      ...summary,
      sku: item?.sku ?? summary.sku,
      name: item?.name ?? item?.item_name ?? summary.name,
      description: item?.description ?? summary.description ?? "",
      last_modified_time: item?.last_modified_time ?? item?.lastModifiedTime ?? summary.last_modified_time,
    },
    rows,
  );
}

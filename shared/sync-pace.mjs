/** Pace Zoho calls and decide which items still need a detail request. */

export const DEFAULT_RATE_PER_MIN = 50;
export const DEFAULT_DAILY_BUDGET = 1800;
export const BULK_BATCH = 50;
export const MIN_BLOCK_BACKOFF_MS = 15 * 60 * 1000;
export const SYNC_INTERVAL_MS = 30 * 60 * 1000;
export const RATE_LIMIT_EXIT = 44;
export const DAILY_LIMIT_EXIT = 45;
export const RATE_LIMIT_MESSAGE =
  "Zoho blocked this organization for too many requests (code 44). The last good inventory is unchanged. Wait at least 15 minutes before syncing again.";
export const DAILY_LIMIT_MESSAGE =
  "Zoho blocked this organization for the daily request limit (code 45). The last good inventory is unchanged. The next sync waits until the next UTC day.";

export class RateLimitError extends Error {
  constructor(message = RATE_LIMIT_MESSAGE) {
    super(message);
    this.name = "RateLimitError";
    this.code = 44;
    this.status = 429;
  }
}

export class DailyLimitError extends Error {
  constructor(message = DAILY_LIMIT_MESSAGE) {
    super(message);
    this.name = "DailyLimitError";
    this.code = 45;
  }
}

export class BudgetExceededError extends Error {
  constructor(needed, remaining) {
    super(`Refusing to sync: this run needs ${needed} more calls and ${remaining} remain in today's budget.`);
    this.name = "BudgetExceededError";
    this.needed = needed;
    this.remaining = remaining;
  }
}

export function isDailyLimited(error) {
  if (!error) return false;
  if (error instanceof DailyLimitError || error.name === "DailyLimitError" || error.code === 45) return true;
  const text = `${error.message ?? ""}`;
  if (/"code"\s*:\s*45\b/.test(text) || /\bcode\s*[:=]\s*45\b/.test(text)) return true;
  return isDailyLimited(error.cause);
}

export function isRateLimited(error) {
  if (!error) return false;
  if (isDailyLimited(error)) return false;
  if (error instanceof RateLimitError || error.name === "RateLimitError") return true;
  if (error.code === 44 || error.status === 429 || error.statusCode === 429) return true;
  const text = `${error.message ?? ""} ${error.code ?? ""} ${error.status ?? ""}`;
  if (/\b429\b/.test(text)) return true;
  if (/"code"\s*:\s*44\b/.test(text) || /\bcode\s*[:=]\s*44\b/.test(text)) return true;
  if (/exceeded the maximum number of requests per minute/i.test(text)) return true;
  return isRateLimited(error.cause);
}

export function createTokenBucket({ perMinute = DEFAULT_RATE_PER_MIN, now = () => Date.now(), sleep = delay } = {}) {
  const limit = Math.max(1, Number(perMinute) || DEFAULT_RATE_PER_MIN);
  const interval = 60000 / limit;
  let nextAt = now();
  let chain = Promise.resolve();
  return {
    perMinute: limit,
    interval,
    take() {
      const run = chain.then(async () => {
        const wait = Math.max(0, nextAt - now());
        if (wait > 0) await sleep(wait);
        nextAt = Math.max(now(), nextAt) + interval;
      });
      chain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function formatProgress(done, total) {
  return `${done}/${total} items`;
}

export function nextBlockBackoff(previous = 0) {
  const prior = Number(previous) || 0;
  if (prior < MIN_BLOCK_BACKOFF_MS) return MIN_BLOCK_BACKOFF_MS;
  return Math.min(prior * 2, 6 * 60 * 60 * 1000);
}

export function cacheIsFresh(cache, now = Date.now(), maxAgeMs = SYNC_INTERVAL_MS) {
  const stamp = Date.parse(cache?.syncedAt ?? "");
  if (!Number.isFinite(stamp)) return false;
  return now - stamp < maxAgeMs;
}

/** Numeric per-location stock on a list row. Blank placeholders do not count. */
export function locationsFromList(item) {
  const list = item?.locations ?? item?.warehouses;
  if (!Array.isArray(list) || list.length === 0) return null;
  const rows = [];
  for (const location of list) {
    const raw = location.location_stock_on_hand ?? location.warehouse_stock_on_hand ?? location.stock_on_hand;
    if (raw === "" || raw == null || !Number.isFinite(Number(raw))) continue;
    rows.push({
      name: location.location_name ?? location.warehouse_name ?? location.name ?? "",
      onHand: Number(raw),
      lastModified: location.last_modified_time ?? item.last_modified_time ?? item.lastModifiedTime ?? null,
    });
  }
  return rows.length > 0 ? rows : null;
}

export function detailFromSummary(summary, locations) {
  const id = String(summary?.item_id ?? summary?.itemId ?? summary?.id ?? "");
  return {
    sku: String(summary?.sku ?? summary?.sku_code ?? "").trim(),
    zohoItemId: id,
    name: String(summary?.name ?? summary?.item_name ?? "").trim(),
    description: summary?.description ?? "",
    lastModified: summary?.last_modified_time ?? summary?.lastModifiedTime ?? "",
    locations,
  };
}

export function msUntilNextUtcDay(now = Date.now()) {
  const date = new Date(now);
  const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
  return Math.max(0, next - date.getTime());
}

export function utcDay(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

/** 1 locations call plus one page per 200 items for each yard. */
export function estimatePrimaryCalls({ yards, itemCount = 1700 }) {
  const pages = Math.max(1, Math.ceil(Math.max(1, itemCount) / 200));
  return 1 + Math.max(0, yards) * pages;
}

export function estimateBulkCalls(itemCount, batchSize = BULK_BATCH) {
  if (itemCount <= 0) return 0;
  return Math.ceil(itemCount / batchSize);
}

/**
 * Location-filtered list rows are specific when a location stock field is numeric,
 * or when stock_on_hand differs across yards. Identical stock_on_hand on every
 * shared item, or no stock field at all, is not per-yard stock.
 */
export function detectStockScope(observations) {
  if (!observations.length || observations.every((row) => row.stock == null)) return "missing";
  if (observations.some((row) => row.field === "location")) return "specific";
  const byItem = new Map();
  for (const row of observations) {
    if (row.stock == null) continue;
    if (!byItem.has(row.itemId)) byItem.set(row.itemId, []);
    byItem.get(row.itemId).push(row.stock);
  }
  let compared = 0;
  let identical = 0;
  for (const stocks of byItem.values()) {
    if (stocks.length < 2) continue;
    compared += 1;
    if (stocks.every((value) => value === stocks[0])) identical += 1;
  }
  if (compared > 0 && identical === compared) return "identical";
  return "specific";
}

export function chunkIds(ids, batchSize = BULK_BATCH) {
  const size = Math.max(1, batchSize);
  const chunks = [];
  for (let index = 0; index < ids.length; index += size) chunks.push(ids.slice(index, index + size));
  return chunks;
}

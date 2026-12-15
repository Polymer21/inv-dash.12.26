/** Pace Zoho calls and decide which items still need a detail request. */

export const DEFAULT_RATE_PER_MIN = 50;
export const MIN_BLOCK_BACKOFF_MS = 15 * 60 * 1000;
export const SYNC_INTERVAL_MS = 30 * 60 * 1000;
export const RATE_LIMIT_EXIT = 44;
export const RATE_LIMIT_MESSAGE =
  "Zoho blocked this organization for too many requests (code 44). The last good inventory is unchanged. Wait at least 15 minutes before syncing again.";

export class RateLimitError extends Error {
  constructor(message = RATE_LIMIT_MESSAGE) {
    super(message);
    this.name = "RateLimitError";
    this.code = 44;
    this.status = 429;
  }
}

export function isRateLimited(error) {
  if (!error) return false;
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

/**
 * Items with location stock on the list row are ready.
 * Ignore-listed names never become detail calls.
 * Unchanged cached items are reused.
 */
export function planDetailFetches({ summaries, cache, ignoreNames = [] }) {
  const ignored = new Set(ignoreNames.map((name) => String(name).trim()).filter(Boolean));
  const stored = cache?.items ?? {};
  const ready = [];
  const pending = [];
  for (const summary of summaries) {
    const name = String(summary?.name ?? summary?.item_name ?? "").trim();
    if (ignored.has(name)) continue;
    const listed = locationsFromList(summary);
    if (listed) {
      ready.push(detailFromSummary(summary, listed));
      continue;
    }
    const id = String(summary?.item_id ?? summary?.itemId ?? summary?.id ?? "");
    const modified = String(summary?.last_modified_time ?? summary?.lastModifiedTime ?? "");
    const prior = stored[id];
    if (prior?.detail && modified && prior.lastModified === modified) {
      ready.push(prior.detail);
      continue;
    }
    pending.push(summary);
  }
  return { ready, pending };
}

import fs from "node:fs";
import path from "node:path";
import {
  BULK_BATCH,
  BudgetExceededError,
  DailyLimitError,
  RateLimitError,
  chunkIds,
  estimateBulkCalls,
  estimatePrimaryCalls,
  isDailyLimited,
  isRateLimited,
  utcDay,
} from "./sync-pace.mjs";
import { extractItems, extractLocations, pageHasMore } from "./zoho-response.mjs";
import { normalizeLocationName } from "./zoho-response.mjs";

export const ITEM_CACHE_PATH = ".cache-not/zoho-items.local.json";
export const BUDGET_PATH = ".cache-not/zoho-budget.local.json";
export const LOCATION_CACHE_PATH = ".cache-not/zoho-locations.local.json";

export function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value)}\n`);
  fs.renameSync(temporary, file);
}

export function readItemCache(file = path.resolve(ITEM_CACHE_PATH)) {
  const parsed = readJson(file, {});
  return {
    syncedAt: parsed.syncedAt ?? null,
    complete: parsed.complete !== false,
    phase: parsed.phase ?? null,
    ids: Array.isArray(parsed.ids) ? parsed.ids : null,
    summaries: parsed.summaries && typeof parsed.summaries === "object" ? parsed.summaries : {},
    items: parsed.items && typeof parsed.items === "object" ? parsed.items : {},
    lastActiveCount: Number(parsed.lastActiveCount) || 0,
  };
}

export function readBudget(file = path.resolve(BUDGET_PATH), now = Date.now(), limit = 1800) {
  const parsed = readJson(file, {});
  const day = utcDay(now);
  if (parsed.day !== day) return { day, calls: 0, limit };
  return { day, calls: Number(parsed.calls) || 0, limit };
}

export function readLocationCache(file = path.resolve(LOCATION_CACHE_PATH)) {
  const parsed = readJson(file, {});
  return Array.isArray(parsed.locations) ? parsed.locations : [];
}

function itemId(item) {
  return String(item?.item_id ?? item?.itemId ?? item?.id ?? "");
}

function itemName(item) {
  return String(item?.name ?? item?.item_name ?? "").trim();
}

/** Per-yard on-hand from a location-filtered list row. Not committed stock. */
export function rowStock(item) {
  const raw = item?.available_stock;
  if (raw === "" || raw == null || !Number.isFinite(Number(raw))) return { stock: null, field: "missing" };
  return { stock: Number(raw), field: "available_stock" };
}

export function matchLocations(locations, { warehouses = [], ignoreLocations = [], unmapped = false } = {}) {
  const ignored = new Set(ignoreLocations.map((name) => normalizeLocationName(name)));
  const available = locations
    .filter((location) => {
      const status = String(location.status ?? "active").toLowerCase();
      return status !== "inactive";
    })
    .map((location) => ({
      id: String(location.location_id ?? location.locationId ?? location.id ?? ""),
      name: String(location.location_name ?? location.name ?? "")
        .trim()
        .replace(/\s*\(warehouse\)\s*$/i, "")
        .trim(),
    }))
    .filter((location) => location.id && location.name && !ignored.has(normalizeLocationName(location.name)));
  if (unmapped) return available.map((location) => ({ ...location, warehouse: null }));
  const byName = new Map(available.map((location) => [normalizeLocationName(location.name), location]));
  const matched = [];
  const matchedIds = new Set();
  let unmatched = 0;
  for (const warehouse of warehouses) {
    const names = [warehouse.name, ...(warehouse.matchNames ?? [])];
    const found = names.map((name) => byName.get(normalizeLocationName(name))).find(Boolean);
    if (!found) {
      unmatched += 1;
      continue;
    }
    matchedIds.add(found.id);
    matched.push({ ...found, warehouse });
  }
  return {
    matched,
    unmatched,
    unmappedLocations: available.filter((location) => !matchedIds.has(location.id)),
  };
}

function slim(summary) {
  return {
    item_id: itemId(summary),
    name: itemName(summary),
    sku: summary.sku ?? summary.sku_code ?? "",
    description: summary.description ?? "",
  };
}

function detailFrom(summary, locations) {
  return {
    sku: String(summary.sku ?? summary.sku_code ?? "").trim(),
    zohoItemId: itemId(summary),
    name: itemName(summary),
    description: summary.description ?? "",
    locations,
  };
}

/**
 * Full batch pull: one location list, then paged items per yard.
 * Falls back to batched list_item_details when those rows are not per-yard stock.
 * The feed writer runs only after the pull finishes.
 */
export async function runSync({
  listLocations,
  listItemsPage,
  listItemDetails = null,
  warehouses = [],
  unmapped = false,
  ignoreNames = [],
  ignoreLocations = [],
  checkpoint = null,
  perMinute = 50,
  batchSize = BULK_BATCH,
  checkpointEvery = 100,
  knownItemCount = null,
  now = () => new Date(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = () => undefined,
  warn = () => undefined,
  budget = { calls: 0, limit: 1800 },
  onCharge = () => undefined,
  onCheckpoint = () => undefined,
  writeFeed = null,
}) {
  const bucket = createTokenBucketSafe(perMinute, now, sleep);
  let halted = null;
  const calls = { locations: 0, list: 0, detail: 0 };

  async function limited(fn) {
    if (halted) throw halted;
    if (budget.calls + 1 > budget.limit) {
      throw new BudgetExceededError(1, Math.max(0, budget.limit - budget.calls));
    }
    await bucket.take();
    try {
      const result = await fn();
      budget.calls += 1;
      onCharge(1);
      return result;
    } catch (error) {
      budget.calls += 1;
      onCharge(1);
      if (isDailyLimited(error)) {
        halted = new DailyLimitError();
        throw halted;
      }
      if (isRateLimited(error)) {
        halted = new RateLimitError();
        throw halted;
      }
      throw error;
    }
  }

  if (checkpoint?.phase === "details" && Array.isArray(checkpoint.ids)) {
    const items = await finishDetails({
      ids: checkpoint.ids,
      summaries: checkpoint.summaries ?? {},
      done: new Map(Object.entries(checkpoint.items ?? {})),
      listItemDetails,
      batchSize,
      checkpointEvery,
      limited,
      calls,
      log,
      onCheckpoint,
      ignoreNames,
    });
    if (writeFeed) writeFeed(items);
    return { items, calls, mode: "bulk", listCalls: calls.list, detailCalls: calls.detail };
  }

  if (knownItemCount != null && !unmapped) {
    const needed = estimatePrimaryCalls({ yards: warehouses.length, itemCount: knownItemCount });
    const remaining = budget.limit - budget.calls;
    if (needed > remaining) throw new BudgetExceededError(needed, Math.max(0, remaining));
  }

  const locationPayload = await limited(() => listLocations());
  calls.locations += 1;
  const locations = extractLocations(locationPayload);
  const mapping = matchLocations(locations, { warehouses, ignoreLocations, unmapped });
  const yards = unmapped ? mapping : mapping.matched;
  if (!unmapped) {
    const unmappedLocations = mapping.unmappedLocations ?? [];
    log(`Unmapped locations: ${unmappedLocations.length}`);
    if (unmappedLocations.length > 0) {
      warn(`Unmapped locations not in the warehouse config: ${unmappedLocations.map((location) => location.name).join(", ")}`);
    }
  }

  const observations = [];
  const summaries = new Map();
  for (const yard of yards) {
    for (let page = 1; page <= 100; page += 1) {
      const payload = await limited(() => listItemsPage({ page, locationId: yard.id }));
      calls.list += 1;
      const batch = extractItems(payload);
      for (const row of batch) {
        const id = itemId(row);
        if (!id) continue;
        summaries.set(id, slim(row));
        const stock = rowStock(row);
        observations.push({ itemId: id, yardId: yard.id, yardName: yard.name, stock: stock.stock, field: stock.field });
      }
      log(`Listed ${summaries.size} items`);
      if (!pageHasMore(payload) || batch.length === 0) break;
    }
  }

  const ignored = new Set(ignoreNames.map((name) => String(name).trim()));
  for (const [id, summary] of summaries) {
    if (ignored.has(summary.name)) summaries.delete(id);
  }
  const activeIds = [...summaries.keys()];
  const scoped = observations.filter((row) => summaries.has(row.itemId));
  const availablePresent = scoped.some((row) => row.stock != null);

  if (availablePresent) {
    const byId = new Map();
    for (const row of observations) {
      if (!summaries.has(row.itemId) || row.stock == null) continue;
      if (!byId.has(row.itemId)) byId.set(row.itemId, []);
      byId.get(row.itemId).push({ name: row.yardName, onHand: row.stock, lastModified: null });
    }
    const items = activeIds.map((id) => detailFrom(summaries.get(id), byId.get(id) ?? []));
    if (writeFeed) writeFeed(items);
    return {
      items,
      calls,
      mode: "location",
      listCalls: calls.list,
      detailCalls: 0,
      locations,
      lastActiveCount: activeIds.length,
    };
  }

  log("List rows have no available_stock. Using batched details.");
  const needed = estimateBulkCalls(activeIds.length, batchSize);
  const remaining = budget.limit - budget.calls;
  if (needed > remaining) throw new BudgetExceededError(needed, Math.max(0, remaining));
  const items = await finishDetails({
    ids: activeIds,
    summaries: Object.fromEntries(summaries),
    done: new Map(),
    listItemDetails,
    batchSize,
    checkpointEvery,
    limited,
    calls,
    log,
    onCheckpoint,
    ignoreNames,
  });
  if (writeFeed) writeFeed(items);
  return {
    items,
    calls,
    mode: "bulk",
    listCalls: calls.list,
    detailCalls: calls.detail,
    locations,
    lastActiveCount: activeIds.length,
  };
}

async function finishDetails({
  ids,
  summaries,
  done,
  listItemDetails,
  batchSize,
  checkpointEvery,
  limited,
  calls,
  log,
  onCheckpoint,
  ignoreNames,
}) {
  if (!listItemDetails) {
    throw new Error("Location-filtered rows did not include per-yard stock, and the bulk details tool is unavailable.");
  }
  const ignored = new Set(ignoreNames.map((name) => String(name).trim()));
  let finished = done.size;
  for (const batch of chunkIds(ids.filter((id) => !done.has(id)), batchSize)) {
    const payload = await limited(() => listItemDetails(batch));
    calls.detail += 1;
    for (const row of extractItems(payload)) {
      const summary = summaries[itemId(row)] ?? slim(row);
      if (ignored.has(itemName(row) || summary.name)) continue;
      const locations = (row.locations ?? row.warehouses ?? []).map((location) => ({
        name: location.location_name ?? location.warehouse_name ?? location.name ?? "",
        onHand: Number(location.location_stock_on_hand ?? location.warehouse_stock_on_hand ?? location.available_stock ?? 0),
        lastModified: null,
      }));
      done.set(itemId(row), {
        sku: String(row.sku ?? summary.sku ?? "").trim(),
        zohoItemId: itemId(row),
        name: itemName(row) || summary.name,
        description: row.description ?? summary.description ?? "",
        locations,
      });
    }
    finished = done.size;
    log(`${finished}/${ids.length} items`);
    if (finished % checkpointEvery < batch.length || finished === ids.length) {
      onCheckpoint({
        complete: false,
        phase: "details",
        ids,
        summaries,
        items: Object.fromEntries(done),
      });
    }
  }
  return ids.map((id) => done.get(id)).filter((item) => item && !ignored.has(item.name));
}

function createTokenBucketSafe(perMinute, now, sleep) {
  const interval = 60000 / Math.max(1, Number(perMinute) || 50);
  let nextAt = now().getTime();
  let chain = Promise.resolve();
  return {
    take() {
      const run = chain.then(async () => {
        const wait = Math.max(0, nextAt - now().getTime());
        if (wait > 0) await sleep(wait);
        nextAt = Math.max(now().getTime(), nextAt) + interval;
      });
      chain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}

export { estimatePrimaryCalls };

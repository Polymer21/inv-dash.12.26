import assert from "node:assert/strict";
import test from "node:test";
import {
  BudgetExceededError,
  DAILY_LIMIT_EXIT,
  MIN_BLOCK_BACKOFF_MS,
  RateLimitError,
  SYNC_INTERVAL_MS,
  cacheIsFresh,
  createTokenBucket,
  formatProgress,
  nextBlockBackoff,
} from "./sync-pace.mjs";
import { runSync } from "./sync-run.mjs";
import { watchDecision } from "../scripts/sync-watch.mjs";

function clock() {
  let t = 0;
  return {
    now: () => new Date(t),
    sleep: async (ms) => {
      t += ms;
    },
    at: () => t,
  };
}

const yards = [
  { id: "example-yard-a", name: "Example Yard A", matchNames: ["Example Yard A"] },
  { id: "example-yard-b", name: "Example Yard B", matchNames: ["Example Yard B"] },
];

function locations() {
  return {
    locations: [
      { location_id: "loc-a", location_name: "Example Yard A" },
      { location_id: "loc-b", location_name: "Example Yard B (Warehouse)" },
    ],
  };
}

function page(rows, more = false) {
  return { items: rows, page_context: { has_more_page: more } };
}

test("the limiter stays within its per-minute budget", async () => {
  const time = clock();
  const bucket = createTokenBucket({ perMinute: 50, now: () => time.now().getTime(), sleep: time.sleep });
  for (let i = 0; i < 50; i += 1) await bucket.take();
  const afterBudget = time.at();
  await bucket.take();
  assert.ok(afterBudget < 60000);
  assert.ok(time.at() >= 60000);
});

test("location-filtered pages become per-yard stock and drop ignored names", async () => {
  const time = clock();
  const details = [];
  let feeds = 0;
  const result = await runSync({
    now: time.now,
    sleep: time.sleep,
    perMinute: 600,
    warehouses: yards,
    ignoreNames: ["Example Ignored Widget"],
    knownItemCount: 2,
    listLocations: async () => locations(),
    listItemsPage: async ({ locationId }) => {
      const stock = locationId === "loc-a" ? 4 : 1;
      return page([
        { item_id: "a", name: "Example One", sku: "DEMO-1", available_stock: stock, actual_available_stock: 99 },
        { item_id: "b", name: "Example Ignored Widget", sku: "DEMO-9", available_stock: 9 },
      ]);
    },
    listItemDetails: async (ids) => {
      details.push(ids);
      return { items: [] };
    },
    writeFeed: () => {
      feeds += 1;
    },
  });
  assert.deepEqual(details, []);
  assert.equal(result.mode, "location");
  assert.equal(result.detailCalls, 0);
  assert.equal(feeds, 1);
  assert.deepEqual(
    result.items.map((item) => item.zohoItemId),
    ["a"],
  );
  const stock = Object.fromEntries(result.items[0].locations.map((row) => [row.name, row.onHand]));
  assert.equal(stock["Example Yard A"], 4);
  assert.equal(stock["Example Yard B"], 1);
});

test("missing available_stock uses batched details and ignores committed stock", async () => {
  const time = clock();
  const batches = [];
  const result = await runSync({
    now: time.now,
    sleep: time.sleep,
    perMinute: 600,
    batchSize: 25,
    warehouses: yards,
    knownItemCount: 2,
    listLocations: async () => locations(),
    listItemsPage: async () =>
      page([
        { item_id: "a", name: "Example One", sku: "DEMO-1", actual_available_stock: 4 },
        { item_id: "b", name: "Example Two", sku: "DEMO-2", actual_available_stock: 4 },
      ]),
    listItemDetails: async (ids) => {
      batches.push(ids);
      return {
        items: ids.map((id) => ({
          item_id: id,
          name: id === "a" ? "Example One" : "Example Two",
          sku: id === "a" ? "DEMO-1" : "DEMO-2",
          locations: [
            { location_name: "Example Yard A", location_stock_on_hand: 2 },
            { location_name: "Example Yard B", location_stock_on_hand: 5 },
          ],
        })),
      };
    },
  });
  assert.equal(result.mode, "bulk");
  assert.deepEqual(batches, [["a", "b"]]);
  assert.equal(result.items[0].locations[0].onHand, 2);
  assert.equal(result.items[0].locations[1].onHand, 5);
});

test("wrapped pages follow data.page_context.has_more_page", async () => {
  const time = clock();
  const pages = [];
  const result = await runSync({
    now: time.now,
    sleep: time.sleep,
    perMinute: 600,
    warehouses: [yards[0]],
    knownItemCount: 2,
    listLocations: async () => ({ locations: [{ location_id: "loc-a", location_name: "Example Yard A" }] }),
    listItemsPage: async ({ page: pageNumber }) => {
      pages.push(pageNumber);
      if (pageNumber === 1) {
        return {
          headers: {},
          status: "success",
          data: {
            items: [{ item_id: "a", name: "Example One", sku: "DEMO-1", available_stock: 2 }],
            page_context: { has_more_page: true },
          },
        };
      }
      return {
        headers: {},
        status: "success",
        data: {
          items: [{ item_id: "b", name: "Example Two", sku: "DEMO-2", available_stock: 6 }],
          page_context: { has_more_page: false },
        },
      };
    },
    listItemDetails: async () => {
      throw new Error("details should not run");
    },
  });
  assert.deepEqual(pages, [1, 2]);
  assert.deepEqual(
    result.items.map((item) => [item.zohoItemId, item.locations[0].onHand]),
    [
      ["a", 2],
      ["b", 6],
    ],
  );
});

test("unmapped locations are counted in the log and named only on the console warning", async () => {
  const time = clock();
  const logs = [];
  const warnings = [];
  const result = await runSync({
    now: time.now,
    sleep: time.sleep,
    perMinute: 600,
    warehouses: [yards[0]],
    knownItemCount: 1,
    log: (line) => logs.push(line),
    warn: (line) => warnings.push(line),
    listLocations: async () => ({
      locations: [
        { location_id: "loc-a", location_name: "Example Yard A", status: "active" },
        { location_id: "loc-c", location_name: "Example Overflow Lot", status: "active" },
        { location_id: "loc-d", location_name: "Example Closed Bin", status: "inactive" },
      ],
    }),
    listItemsPage: async () => page([{ item_id: "a", name: "Example One", sku: "DEMO-1", available_stock: 3 }]),
    listItemDetails: async () => {
      throw new Error("details should not run");
    },
  });
  assert.ok(logs.includes("Unmapped locations: 1"));
  assert.equal(logs.some((line) => line.includes("Example Overflow Lot")), false);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Example Overflow Lot/);
  assert.equal(JSON.stringify(result.items).includes("Example Overflow Lot"), false);
});

test("items missing from the active list are pruned", async () => {
  const time = clock();
  const result = await runSync({
    now: time.now,
    sleep: time.sleep,
    perMinute: 600,
    warehouses: [yards[0]],
    knownItemCount: 1,
    listLocations: async () => ({ locations: [{ location_id: "loc-a", location_name: "Example Yard A" }] }),
    listItemsPage: async () => page([{ item_id: "a", name: "Example One", sku: "DEMO-1", available_stock: 3 }]),
    listItemDetails: async () => {
      throw new Error("details should not run");
    },
  });
  assert.deepEqual(
    result.items.map((item) => item.zohoItemId),
    ["a"],
  );
});

test("a sync that would exceed the daily budget does not start", async () => {
  const time = clock();
  let locationsCalled = 0;
  await assert.rejects(
    () =>
      runSync({
        now: time.now,
        sleep: time.sleep,
        warehouses: yards,
        knownItemCount: 1700,
        budget: { calls: 1790, limit: 1800 },
        listLocations: async () => {
          locationsCalled += 1;
          return locations();
        },
        listItemsPage: async () => page([]),
      }),
    (error) => error instanceof BudgetExceededError && error.remaining === 10,
  );
  assert.equal(locationsCalled, 0);
});

test("fallback checkpoint resume only fetches the remaining ids", async () => {
  const time = clock();
  const seen = [];
  const checkpoints = [];
  const base = {
    now: time.now,
    sleep: time.sleep,
    perMinute: 600,
    batchSize: 2,
    checkpointEvery: 2,
    warehouses: yards,
    knownItemCount: 4,
    listLocations: async () => locations(),
    listItemsPage: async () =>
      page(
        ["a", "b", "c", "d"].map((id) => ({
          item_id: id,
          name: `Example ${id}`,
          sku: `DEMO-${id}`,
          available_stock: undefined,
        })),
      ),
  };
  await assert.rejects(
    () =>
      runSync({
        ...base,
        onCheckpoint: (state) => checkpoints.push(state),
        writeFeed: () => {
          throw new Error("feed written early");
        },
        listItemDetails: async (ids) => {
          seen.push(ids);
          if (seen.length === 2) {
            const error = new Error('{"code":44}');
            error.code = 44;
            throw error;
          }
          return {
            items: ids.map((id) => ({
              item_id: id,
              name: `Example ${id}`,
              sku: `DEMO-${id}`,
              locations: [{ location_name: "Example Yard A", location_stock_on_hand: 1 }],
            })),
          };
        },
      }),
    (error) => error instanceof RateLimitError,
  );
  assert.equal(checkpoints.length > 0, true);
  const saved = checkpoints.at(-1);
  const resumed = [];
  const result = await runSync({
    ...base,
    checkpoint: saved,
    listItemDetails: async (ids) => {
      resumed.push(ids);
      return {
        items: ids.map((id) => ({
          item_id: id,
          name: `Example ${id}`,
          sku: `DEMO-${id}`,
          locations: [{ location_name: "Example Yard A", location_stock_on_hand: 1 }],
        })),
      };
    },
  });
  assert.deepEqual(resumed.flat(), ["c", "d"]);
  assert.equal(result.items.length, 4);
});

test("code 44 and code 45 stop the run before another call", async () => {
  const time = clock();
  for (const code of [44, 45]) {
    const pages = [];
    await assert.rejects(
      () =>
        runSync({
          now: time.now,
          sleep: time.sleep,
          perMinute: 600,
          warehouses: [yards[0]],
          knownItemCount: 1,
          listLocations: async () => ({ locations: [{ location_id: "loc-a", location_name: "Example Yard A" }] }),
          listItemsPage: async () => {
            pages.push(code);
            const error = new Error(`{"code":${code}}`);
            error.code = code;
            throw error;
          },
          writeFeed: () => {
            throw new Error("feed written");
          },
        }),
      (error) => (code === 44 ? error instanceof RateLimitError : error.name === "DailyLimitError"),
    );
    assert.deepEqual(pages, [code]);
  }
});

test("progress lines are counts only", () => {
  assert.equal(formatProgress(312, 1687), "312/1687 items");
});

test("backoff doubles across the wait and resets only after success", () => {
  const fresh = { syncedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString() };
  assert.equal(cacheIsFresh(fresh, Date.now(), SYNC_INTERVAL_MS), true);
  assert.equal(watchDecision({ cache: fresh, exitCode: null }).action, "skip");

  let backoff = 0;
  let step = watchDecision({ cache: {}, exitCode: 44, backoffMs: backoff });
  assert.equal(step.action, "backoff");
  assert.equal(step.wait, MIN_BLOCK_BACKOFF_MS);
  backoff = step.backoffMs;
  step = watchDecision({ cache: fresh, exitCode: null, backoffMs: backoff });
  assert.equal(step.action, "sync");
  assert.equal(step.backoffMs, MIN_BLOCK_BACKOFF_MS);
  step = watchDecision({ cache: {}, exitCode: 44, backoffMs: step.backoffMs });
  assert.equal(step.wait, MIN_BLOCK_BACKOFF_MS * 2);
  assert.equal(nextBlockBackoff(MIN_BLOCK_BACKOFF_MS), MIN_BLOCK_BACKOFF_MS * 2);
  step = watchDecision({ cache: {}, exitCode: 0, backoffMs: step.backoffMs });
  assert.equal(step.backoffMs, 0);

  const almostMidnight = Date.parse("2026-12-15T23:00:00.000Z");
  const daily = watchDecision({ cache: {}, exitCode: DAILY_LIMIT_EXIT, now: almostMidnight, backoffMs: MIN_BLOCK_BACKOFF_MS });
  assert.equal(daily.action, "wait-utc");
  assert.equal(daily.wait, 60 * 60 * 1000);
  assert.equal(daily.backoffMs, MIN_BLOCK_BACKOFF_MS);
});

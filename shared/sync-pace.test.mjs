import assert from "node:assert/strict";
import test from "node:test";
import {
  MIN_BLOCK_BACKOFF_MS,
  RateLimitError,
  SYNC_INTERVAL_MS,
  cacheIsFresh,
  createTokenBucket,
  formatProgress,
  nextBlockBackoff,
  planDetailFetches,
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

test("the limiter stays within its per-minute budget", async () => {
  const time = clock();
  const bucket = createTokenBucket({ perMinute: 50, now: () => time.now().getTime(), sleep: time.sleep });
  for (let i = 0; i < 50; i += 1) await bucket.take();
  const afterBudget = time.at();
  await bucket.take();
  assert.ok(afterBudget < 60000);
  assert.ok(time.at() >= 60000);
});

test("incremental cache skips unchanged items and ignore-listed names", () => {
  const plan = planDetailFetches({
    ignoreNames: ["Example Ignored Widget"],
    cache: {
      items: {
        a: { lastModified: "2026-01-01T00:00:00.000Z", detail: { zohoItemId: "a", name: "Example One", locations: [] } },
      },
    },
    summaries: [
      { item_id: "a", name: "Example One", last_modified_time: "2026-01-01T00:00:00.000Z" },
      { item_id: "b", name: "Example Two", last_modified_time: "2026-01-02T00:00:00.000Z" },
      { item_id: "c", name: "Example Ignored Widget", last_modified_time: "2026-01-03T00:00:00.000Z" },
      {
        item_id: "d",
        name: "Example Three",
        last_modified_time: "2026-01-04T00:00:00.000Z",
        locations: [{ location_name: "Example Yard A", location_stock_on_hand: 3 }],
      },
    ],
  });
  assert.deepEqual(
    plan.pending.map((item) => item.item_id),
    ["b"],
  );
  assert.deepEqual(
    plan.ready.map((item) => item.zohoItemId),
    ["a", "d"],
  );
});

test("list rows that already include location stock do not call get_item", async () => {
  const time = clock();
  const gets = [];
  const result = await runSync({
    now: time.now,
    sleep: time.sleep,
    perMinute: 50,
    ignoreNames: ["Example Ignored Widget"],
    listPage: async () => ({
      items: [
        {
          item_id: "a",
          name: "Example One",
          sku: "DEMO-1",
          last_modified_time: "2026-01-01T00:00:00.000Z",
          locations: [{ location_name: "Example Yard A", location_stock_on_hand: 4 }],
        },
        { item_id: "b", name: "Example Ignored Widget", sku: "DEMO-9" },
      ],
      page_context: { has_more_page: false },
    }),
    getItem: async (summary) => {
      gets.push(summary.item_id);
      return { zohoItemId: summary.item_id, name: summary.name, locations: [] };
    },
  });
  assert.deepEqual(gets, []);
  assert.equal(result.detailCalls, 0);
  assert.equal(result.listCalls, 1);
  assert.deepEqual(
    result.items.map((item) => item.zohoItemId),
    ["a"],
  );
});

test("a second sync does not detail-fetch an unchanged item", async () => {
  const time = clock();
  const pages = [
    {
      items: [
        { item_id: "a", name: "Example One", sku: "DEMO-1", last_modified_time: "2026-01-01T00:00:00.000Z" },
        { item_id: "b", name: "Example Two", sku: "DEMO-2", last_modified_time: "2026-01-02T00:00:00.000Z" },
      ],
      page_context: { has_more_page: false },
    },
  ];
  const firstGets = [];
  const first = await runSync({
    now: time.now,
    sleep: time.sleep,
    perMinute: 600,
    listPage: async () => pages[0],
    getItem: async (summary) => {
      firstGets.push(summary.item_id);
      return {
        zohoItemId: summary.item_id,
        name: summary.name,
        sku: summary.sku,
        lastModified: summary.last_modified_time,
        locations: [{ name: "Example Yard A", onHand: 1 }],
      };
    },
  });
  assert.deepEqual(firstGets.sort(), ["a", "b"]);

  const secondGets = [];
  const second = await runSync({
    now: time.now,
    sleep: time.sleep,
    perMinute: 600,
    cache: first.cache,
    listPage: async (_page, query) => {
      assert.ok(query.last_modified_time);
      return {
        items: [{ item_id: "b", name: "Example Two", sku: "DEMO-2", last_modified_time: "2026-01-05T00:00:00.000Z" }],
        page_context: { has_more_page: false },
      };
    },
    getItem: async (summary) => {
      secondGets.push(summary.item_id);
      return {
        zohoItemId: summary.item_id,
        name: summary.name,
        sku: summary.sku,
        lastModified: summary.last_modified_time,
        locations: [{ name: "Example Yard A", onHand: 2 }],
      };
    },
  });
  assert.deepEqual(secondGets, ["b"]);
  assert.equal(second.items.find((item) => item.zohoItemId === "a").locations[0].onHand, 1);
});

test("code 44 stops the run and does not continue", async () => {
  const time = clock();
  const pages = [];
  const gets = [];
  await assert.rejects(
    () =>
      runSync({
        now: time.now,
        sleep: time.sleep,
        perMinute: 600,
        listPage: async (page) => {
          pages.push(page);
          if (page === 2) {
            const error = new Error('{"code":44,"message":"exceeded the maximum number of requests per minute"}');
            error.code = 44;
            throw error;
          }
          return {
            items: [{ item_id: "a", name: "Example One", sku: "DEMO-1", last_modified_time: "2026-01-01T00:00:00.000Z" }],
            page_context: { has_more_page: true },
          };
        },
        getItem: async (summary) => {
          gets.push(summary.item_id);
          return { zohoItemId: summary.item_id, name: summary.name, locations: [] };
        },
      }),
    (error) => error instanceof RateLimitError,
  );
  assert.deepEqual(pages, [1, 2]);
  assert.deepEqual(gets, []);
});

test("progress lines are counts only", () => {
  assert.equal(formatProgress(312, 1687), "312/1687 items");
});

test("a fresh cache skips the watcher start, and a block waits at least 15 minutes", () => {
  const fresh = { syncedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString() };
  assert.equal(cacheIsFresh(fresh, Date.now(), SYNC_INTERVAL_MS), true);
  assert.equal(cacheIsFresh({ syncedAt: new Date(Date.now() - 40 * 60 * 1000).toISOString() }, Date.now(), SYNC_INTERVAL_MS), false);
  assert.equal(watchDecision({ cache: fresh, exitCode: null }).action, "skip");
  assert.equal(nextBlockBackoff(0), MIN_BLOCK_BACKOFF_MS);
  assert.equal(nextBlockBackoff(MIN_BLOCK_BACKOFF_MS), MIN_BLOCK_BACKOFF_MS * 2);
  const blocked = watchDecision({ cache: {}, exitCode: 44, backoffMs: 0 });
  assert.equal(blocked.action, "backoff");
  assert.equal(blocked.wait, MIN_BLOCK_BACKOFF_MS);
});

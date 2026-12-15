import assert from "node:assert/strict";
import test from "node:test";
import { buildFeed } from "./build-feed.mjs";
import { extractItem, extractItems, formatSyncSummary, normalizeLocationName, pageHasMore } from "./zoho-response.mjs";

test("wrapped list pages keep going while has_more_page is true", async () => {
  const pages = [
    {
      headers: { "content-type": "application/json" },
      status: "success",
      data: {
        items: [{ item_id: "1", name: "Demo one" }],
        page_context: { page: 1, per_page: 200, has_more_page: true },
      },
    },
    {
      headers: {},
      status: "success",
      data: {
        items: [{ item_id: "2", name: "Demo two" }],
        page_context: { page: 2, per_page: 200, has_more_page: false },
      },
    },
  ];
  const seen = [];
  let page = 1;
  for (;;) {
    const payload = pages[page - 1];
    seen.push(...extractItems(payload));
    if (!pageHasMore(payload) || page >= pages.length) break;
    page += 1;
  }
  assert.equal(page, 2);
  assert.deepEqual(
    seen.map((item) => item.item_id),
    ["1", "2"],
  );
  assert.equal(pageHasMore(pages[0]), true);
  assert.equal(pageHasMore(pages[1]), false);
  assert.equal(pageHasMore({ items: [{ item_id: "9" }], page_context: { has_more_page: true } }), true);
});

test("get_item unwraps the item inside data", () => {
  const item = extractItem({
    headers: {},
    status: "success",
    data: { item: { item_id: "1", name: "Demo", locations: [] } },
  });
  assert.equal(item.name, "Demo");
  assert.equal(extractItem({ item: { name: "Plain" } }).name, "Plain");
});

test("location names ignore a trailing warehouse suffix", () => {
  assert.equal(normalizeLocationName("Example Yard A (Warehouse)"), "example yard a");
  assert.equal(normalizeLocationName("  example yard a (warehouse) "), "example yard a");
  assert.equal(normalizeLocationName("Example Yard A"), "example yard a");
});

test("stock matches a configured yard when Zoho appends (Warehouse)", () => {
  const feed = buildFeed({
    warehouses: [
      {
        id: "example-yard-a",
        name: "Example Yard A",
        matchNames: ["Example Yard A"],
        address: { line1: "100 Example Avenue", city: "Sample City", state: "MN", zip: "00001" },
        lat: 44.95,
        lng: -93.1,
        region: "region-a",
        regionLabel: "Region A",
      },
    ],
    organizationId: "example",
    system: "example",
    pulledAt: "2026-12-15T03:05:00.000Z",
    items: [
      {
        sku: "DEMO-2001",
        name: "Rail115 Standard 40 N",
        description: "New - example",
        locations: [{ name: "Example Yard A (Warehouse)", onHand: 8 }],
      },
    ],
  });
  assert.deepEqual(feed.stock, [{ sku: "DEMO-2001", warehouseId: "example-yard-a", unitsOnHand: 8 }]);
});

test("sync summary is counts only", () => {
  const line = formatSyncSummary({
    pages: 9,
    seen: 1800,
    kept: 40,
    ignored: 1760,
    unitsByWarehouse: { "example-yard-a": 12, "example-yard-b": 4 },
  });
  assert.match(line, /pages=9 items_seen=1800 items_kept=40 ignored=1760/);
  assert.match(line, /example-yard-a=12/);
  assert.equal(line.includes("Rail115"), false);
});

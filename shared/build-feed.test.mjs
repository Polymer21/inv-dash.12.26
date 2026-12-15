import assert from "node:assert/strict";
import test from "node:test";
import { buildFeed } from "./build-feed.mjs";

const warehouses = [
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
  {
    id: "example-yard-b",
    name: "Example Yard B",
    matchNames: ["Example Yard B"],
    address: { line1: "200 Practice Road", city: "Demo Town", state: "TX", zip: "00002" },
    lat: 32.75,
    lng: -96.8,
    region: "region-b",
    regionLabel: "Region B",
  },
];

test("buildFeed keeps configured yards, on-hand units, and parsed fields", () => {
  const feed = buildFeed({
    warehouses,
    organizationId: "example",
    system: "example",
    pulledAt: "2026-12-15T03:05:00.000Z",
    items: [
      {
        sku: "DEMO-1001",
        name: "Rail115 Standard 40 N",
        description: "New - example",
        locations: [
          { name: "Example Yard A", onHand: 12.5, lastModified: "2026-12-14T18:00:00.000Z" },
          { name: "Example Yard B", onHand: 0 },
          { name: "Dropship", onHand: 99 },
        ],
      },
      {
        sku: "DEMO-1002",
        name: "Rail 132 R1",
        description: "",
        locations: [{ name: "example yard b", onHand: 4, lastModified: "2026-12-14T20:00:00.000Z" }],
      },
      {
        sku: "DEMO-SKIP",
        name: "Not a rail item",
        locations: [{ name: "Example Yard A", onHand: 50 }],
      },
    ],
  });

  assert.equal(feed.schemaVersion, 1);
  assert.equal(feed.source.organizationId, "example");
  assert.equal(feed.source.lastSyncAt, "2026-12-15T03:05:00.000Z");
  assert.deepEqual(
    feed.stock.map((row) => [row.sku, row.warehouseId, row.unitsOnHand]),
    [
      ["DEMO-1001", "example-yard-a", 12.5],
      ["DEMO-1002", "example-yard-b", 4],
    ],
  );
  assert.equal(feed.skus[0].unit, "PER NT");
  assert.equal(feed.skus[0].railBase, "115");
  assert.equal(feed.skus[0].condition, "new");
  assert.equal(feed.skus[1].condition, "relay");
  assert.equal(feed.skus[1].relayGrade, "R1");
  assert.equal(feed.warehouses[0].lastSyncedAt, "2026-12-14T18:00:00.000Z");
  assert.equal(feed.warehouses[1].lastSyncedAt, "2026-12-14T20:00:00.000Z");
  assert.deepEqual(feed.dimensions.region.map((region) => region.label), ["Region A", "Region B"]);
  assert.ok(!JSON.stringify(feed).includes("Dropship"));
});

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
    ignoreLocations: ["Example Overflow Lot"],
    items: [
      {
        sku: "DEMO-1001",
        name: "Rail115 Standard 40 N",
        description: "New - example",
        locations: [
          { name: "Example Yard A", onHand: 12.5, lastModified: "2026-12-14T18:00:00.000Z" },
          { name: "Example Yard B", onHand: 0 },
          { name: "Example Overflow Lot", onHand: 99 },
        ],
      },
      {
        sku: "DEMO-1002",
        name: "Rail 132 R1",
        description: "",
        locations: [{ name: "example yard b", onHand: 4, lastModified: "2026-12-14T20:00:00.000Z" }],
      },
      {
        sku: "DEMO-1003",
        name: "Bolts hex",
        locations: [{ name: "Example Yard A (Warehouse)", onHand: 7 }],
      },
      {
        sku: "DEMO-ZERO",
        name: "Rail80 Standard 40 N",
        locations: [{ name: "Example Yard A", onHand: 0 }],
      },
    ],
  });

  assert.equal(feed.schemaVersion, 1);
  assert.deepEqual(
    feed.stock.map((row) => [row.sku, row.warehouseId, row.unitsOnHand]),
    [
      ["DEMO-1001", "example-yard-a", 12.5],
      ["DEMO-1002", "example-yard-b", 4],
      ["DEMO-1003", "example-yard-a", 7],
    ],
  );
  assert.equal(feed.skus[0].unit, "PER NT");
  assert.equal(feed.skus[0].section, 115);
  assert.equal(feed.skus[0].sectionLabel, "115");
  assert.equal(feed.skus[0].base, "5 1/2");
  assert.equal(feed.skus[0].condition, "New");
  assert.equal(feed.skus[1].section, 132);
  assert.equal(feed.skus[1].base, "6");
  assert.equal(feed.skus[1].condition, "Relay");
  assert.equal(feed.skus[1].grade, "R1");
  assert.equal(feed.skus[2].family, "Bolts");
  assert.equal(feed.diagnostics.skippedZero, 1);
  assert.equal(feed.warehouses[0].lastSyncedAt, "2026-12-14T18:00:00.000Z");
  assert.equal(feed.warehouses[1].lastSyncedAt, "2026-12-14T20:00:00.000Z");
  assert.ok(feed.dimensions.section.some((entry) => entry.id === "115" && entry.label === "115"));
  assert.ok(feed.dimensions.base.some((entry) => entry.id === "5 1/2" && entry.label === '5 1/2"'));
  assert.ok(!JSON.stringify(feed).includes("Example Overflow Lot"));
  assert.ok(!feed.skus.some((sku) => sku.sku === "DEMO-ZERO"));
});

test("ignored item names are dropped from stock and counts", () => {
  const feed = buildFeed({
    warehouses,
    organizationId: "example",
    system: "example",
    pulledAt: "2026-12-15T03:05:00.000Z",
    ignoreNames: ["Example Ignored Widget"],
    items: [
      {
        sku: "DEMO-9",
        name: "Example Ignored Widget",
        locations: [{ name: "Example Yard A", onHand: 50 }],
      },
      {
        sku: "DEMO-1001",
        name: "Rail115 Standard 40 N",
        locations: [{ name: "Example Yard A", onHand: 3 }],
      },
    ],
  });
  assert.deepEqual(feed.skus.map((sku) => sku.sku), ["DEMO-1001"]);
  assert.equal(feed.diagnostics.skippedIgnored, 1);
  assert.equal(JSON.stringify(feed).includes("Example Ignored Widget"), false);
});

test("a missing warehouse map keeps stocked locations and skips the ignore list", () => {
  const feed = buildFeed({
    warehouses: [],
    unmapped: true,
    ignoreLocations: ["Example Overflow Lot"],
    organizationId: "example",
    system: "example",
    pulledAt: "2026-12-15T03:05:00.000Z",
    items: [
      {
        sku: "DEMO-1001",
        name: "Rail115 Standard 40 N",
        locations: [
          { name: "Sample Bin A (Warehouse)", onHand: 5 },
          { name: "sample bin a", onHand: 2 },
          { name: "Example Overflow Lot", onHand: 9 },
        ],
      },
    ],
  });
  assert.equal(feed.warehouses.length, 1);
  assert.equal(feed.warehouses[0].name, "Sample Bin A");
  assert.equal(feed.warehouses[0].lat, null);
  assert.equal(feed.warehouses[0].mapped, false);
  assert.equal(feed.stock[0].unitsOnHand, 7);
  assert.equal(JSON.stringify(feed).includes("Example Overflow Lot"), false);
  assert.equal(JSON.stringify(feed).includes("Example Yard"), false);
});

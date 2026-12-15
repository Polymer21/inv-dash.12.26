import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

test("committed example data is labelled example and has no live feed", () => {
  const feed = JSON.parse(fs.readFileSync("public/data/inventory.example.json", "utf8"));
  const warehouses = JSON.parse(fs.readFileSync("config/warehouses.example.json", "utf8"));
  assert.equal(feed.source.system, "example");
  assert.equal(feed.source.organizationId, "example");
  assert.ok(feed.warehouses.every((warehouse) => warehouse.name.startsWith("Example ")));
  assert.ok(warehouses.warehouses.every((warehouse) => warehouse.name.startsWith("Example ")));
  const blob = `${JSON.stringify(feed)}\n${JSON.stringify(warehouses)}`;
  assert.equal(/https?:\/\//.test(blob), false);
  assert.equal(feed.skus.every((sku) => sku.sku.startsWith("DEMO-")), true);
  assert.equal(feed.skus.every((sku) => sku.unit === "PER NT"), true);
});

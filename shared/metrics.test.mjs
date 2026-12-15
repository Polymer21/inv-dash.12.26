import assert from "node:assert/strict";
import test from "node:test";
import { indexFeed, kpis, optionCounts, warehouseStats } from "./metrics.mjs";

const feed = {
  dimensions: {
    family: [{ id: "Rail", label: "Rail" }],
    condition: [
      { id: "New", label: "New" },
      { id: "Relay", label: "Relay" },
    ],
    section: [
      { id: "115", label: "115" },
      { id: "132", label: "132" },
    ],
    grade: [],
    productType: [
      { id: "Standard", label: "Standard" },
      { id: "Head Hardened", label: "Head Hardened" },
    ],
    finish: [],
    length: [],
    base: [
      { id: "5 1/2", label: '5 1/2"' },
      { id: "6", label: '6"' },
    ],
    region: [
      { id: "region-a", label: "Region A" },
      { id: "region-b", label: "Region B" },
    ],
  },
  warehouses: [
    { id: "a", region: "region-a" },
    { id: "b", region: "region-b" },
  ],
  skus: [
    { sku: "S1", section: 115, condition: "New", productType: "Standard", family: "Rail", base: "5 1/2" },
    { sku: "S2", section: 132, condition: "New", productType: "Head Hardened", family: "Rail", base: "6" },
    { sku: "S3", section: 115, condition: "Relay", productType: "Standard", family: "Rail", base: "5 1/2" },
  ],
  stock: [
    { sku: "S1", warehouseId: "a", unitsOnHand: 100 },
    { sku: "S2", warehouseId: "b", unitsOnHand: 40 },
    { sku: "S3", warehouseId: "a", unitsOnHand: 10 },
    { sku: "S1", warehouseId: "b", unitsOnHand: 0 },
  ],
};

const index = indexFeed(feed);

test("cross-filter counts ignore the slicer's own selection and hide zeros", () => {
  const filters = { section: ["115"], condition: ["New"], family: null };
  const sections = optionCounts(index, filters, "section");
  assert.equal(sections.get("115"), 100);
  assert.equal(sections.get("132"), 40);

  const totals = kpis(index, filters);
  assert.equal(totals.units, 100);
  assert.equal(totals.warehouses, 1);
  assert.equal(totals.skus, 1);

  const stats = warehouseStats(index, filters, "a");
  assert.equal(stats.units, 100);
  assert.equal(stats.byCondition.length, 1);
  assert.equal(stats.byCondition[0].pct, 100);
  assert.equal(stats.bySection[0].label, "115");
});

test("a null selection does not constrain, and an empty selection matches nothing", () => {
  const open = kpis(index, { section: null, condition: null });
  assert.equal(open.units, 150);
  const closed = kpis(index, { section: [], condition: null });
  assert.equal(closed.units, 0);
});

test("a missing dimension value is counted as not specified", () => {
  const withBlank = {
    ...feed,
    skus: [...feed.skus, { sku: "S4", section: null, condition: "New", productType: "Standard", family: "Bolts", base: null }],
    stock: [...feed.stock, { sku: "S4", warehouseId: "a", unitsOnHand: 5 }],
  };
  const counts = optionCounts(indexFeed(withBlank), { condition: ["New"] }, "section");
  assert.equal(counts.get("__none__"), 5);
});

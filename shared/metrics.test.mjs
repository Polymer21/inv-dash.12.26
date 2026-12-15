import assert from "node:assert/strict";
import test from "node:test";
import { indexFeed, kpis, optionCounts, warehouseStats } from "./metrics.mjs";

const feed = {
  dimensions: {
    railBase: [
      { id: "A", label: "Base A" },
      { id: "B", label: "Base B" },
    ],
    condition: [
      { id: "new", label: "New" },
      { id: "relay", label: "Relay" },
    ],
    productType: [
      { id: "t1", label: "Type 1" },
      { id: "t2", label: "Type 2" },
    ],
    region: [
      { id: "region-a", label: "Region A" },
      { id: "region-b", label: "Region B" },
    ],
    length: [],
  },
  warehouses: [
    { id: "a", region: "region-a" },
    { id: "b", region: "region-b" },
  ],
  skus: [
    { sku: "S1", railBase: "A", condition: "new", productType: "t1" },
    { sku: "S2", railBase: "B", condition: "new", productType: "t2" },
    { sku: "S3", railBase: "A", condition: "relay", productType: "t1" },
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
  const filters = { railBase: ["A"], condition: ["new"], productType: null, region: null, length: null };
  const bases = optionCounts(index, filters, "railBase");
  assert.equal(bases.get("A"), 100);
  assert.equal(bases.get("B"), 40);
  assert.equal(bases.has("missing"), false);

  const totals = kpis(index, filters);
  assert.equal(totals.units, 100);
  assert.equal(totals.warehouses, 1);
  assert.equal(totals.skus, 1);

  const stats = warehouseStats(index, filters, "a");
  assert.equal(stats.units, 100);
  assert.equal(stats.byCondition.length, 1);
  assert.equal(stats.byCondition[0].pct, 100);
});

test("a null selection does not constrain, and an empty selection matches nothing", () => {
  const open = kpis(index, {
    railBase: null,
    condition: null,
    productType: null,
    region: null,
    length: null,
  });
  assert.equal(open.units, 150);
  const closed = kpis(index, {
    railBase: [],
    condition: null,
    productType: null,
    region: null,
    length: null,
  });
  assert.equal(closed.units, 0);
});

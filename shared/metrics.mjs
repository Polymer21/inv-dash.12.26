/**
 * Client-side aggregations. Null on a multi-select dimension means "no constraint".
 * An empty array means "match nothing" (every box cleared on a pinned slicer).
 */

export const NONE = "__none__";

const SKU_DIMS = ["family", "condition", "section", "grade", "productType", "finish", "length", "base"];

export function indexFeed(feed) {
  const skuByCode = new Map(feed.skus.map((sku) => [sku.sku, sku]));
  const whById = new Map(feed.warehouses.map((warehouse) => [warehouse.id, warehouse]));
  return { feed, skuByCode, whById };
}

function includes(selection, value) {
  if (selection == null) return true;
  return selection.includes(value);
}

export function dimensionValue(record, dimension) {
  const raw = dimension === "region" ? record.region : record[dimension];
  if (raw == null || raw === "") return NONE;
  return String(raw);
}

export function rowMatches(index, row, filters, ignore) {
  if (!(row.unitsOnHand > 0)) return false;
  const sku = index.skuByCode.get(row.sku);
  const warehouse = index.whById.get(row.warehouseId);
  if (!sku || !warehouse) return false;
  for (const dimension of SKU_DIMS) {
    if (ignore === dimension) continue;
    if (!includes(filters[dimension], dimensionValue(sku, dimension))) return false;
  }
  if (ignore !== "region" && !includes(filters.region, dimensionValue(warehouse, "region"))) return false;
  return true;
}

export function matchingStock(index, filters, ignore) {
  return index.feed.stock.filter((row) => rowMatches(index, row, filters, ignore));
}

export function sumUnits(rows) {
  return rows.reduce((total, row) => total + row.unitsOnHand, 0);
}

export function kpis(index, filters) {
  const rows = matchingStock(index, filters);
  const skuIds = new Set();
  const warehouseIds = new Set();
  const typeIds = new Set();
  let units = 0;
  for (const row of rows) {
    units += row.unitsOnHand;
    skuIds.add(row.sku);
    warehouseIds.add(row.warehouseId);
    const sku = index.skuByCode.get(row.sku);
    if (sku?.productType) typeIds.add(sku.productType);
  }
  const allUnits = sumUnits(index.feed.stock.filter((row) => row.unitsOnHand > 0));
  const allTypes = (index.feed.dimensions.productType ?? []).filter((entry) => entry.id !== NONE).length;
  return {
    units,
    allUnits,
    warehouses: warehouseIds.size,
    allWarehouses: index.feed.warehouses.length,
    productTypes: typeIds.size,
    allProductTypes: allTypes,
    skus: skuIds.size,
    allSkus: index.feed.skus.length,
  };
}

export function optionCounts(index, filters, dimension) {
  const rows = matchingStock(index, filters, dimension);
  const counts = new Map();
  for (const row of rows) {
    const sku = index.skuByCode.get(row.sku);
    const warehouse = index.whById.get(row.warehouseId);
    if (!sku || !warehouse) continue;
    const key = dimension === "region" ? dimensionValue(warehouse, "region") : dimensionValue(sku, dimension);
    counts.set(key, (counts.get(key) ?? 0) + row.unitsOnHand);
  }
  return counts;
}

function labelFor(feed, dimension, id) {
  if (id === NONE) return "—";
  const list = feed.dimensions[dimension] ?? [];
  return list.find((entry) => entry.id === id)?.label ?? id;
}

function breakdown(index, rows, dimension) {
  const totals = new Map();
  for (const row of rows) {
    const sku = index.skuByCode.get(row.sku);
    const warehouse = index.whById.get(row.warehouseId);
    if (!sku || !warehouse) continue;
    const id = dimension === "region" ? dimensionValue(warehouse, "region") : dimensionValue(sku, dimension);
    totals.set(id, (totals.get(id) ?? 0) + row.unitsOnHand);
  }
  const grand = [...totals.values()].reduce((sum, value) => sum + value, 0);
  return [...totals.entries()]
    .filter(([, units]) => units > 0)
    .map(([id, units]) => ({
      id,
      label: labelFor(index.feed, dimension, id),
      units,
      pct: grand > 0 ? Math.round((units / grand) * 100) : 0,
    }))
    .sort((a, b) => b.units - a.units || a.label.localeCompare(b.label));
}

export function warehouseStats(index, filters, warehouseId) {
  const rows = matchingStock(index, filters).filter((row) => row.warehouseId === warehouseId);
  const units = sumUnits(rows);
  const skuIds = new Set(rows.map((row) => row.sku));
  const byType = breakdown(index, rows, "productType");
  return {
    units,
    skuCount: skuIds.size,
    topTypes: byType.slice(0, 3),
    bySection: breakdown(index, rows, "section"),
    byBase: breakdown(index, rows, "base"),
    byCondition: breakdown(index, rows, "condition"),
    byProductType: byType,
    rows,
  };
}

export function visibleWarehouses(index, filters) {
  const rows = matchingStock(index, filters);
  const ids = new Set(rows.map((row) => row.warehouseId));
  return index.feed.warehouses.filter((warehouse) => ids.has(warehouse.id));
}

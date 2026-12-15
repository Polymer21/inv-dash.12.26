import { familyRank, parseItem } from "../src/lib/parseItem.ts";
import { baseInches, baseLabel } from "../src/lib/railBaseWidth.ts";
import { normalizeLocationName } from "./zoho-response.mjs";

export const NONE = "__none__";

function iso(value, fallback) {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toISOString();
}

/**
 * Turn inventory items plus warehouse config into a schemaVersion 1 feed.
 * Zero on-hand in every included location is omitted and counted.
 * Names in ignoreNames are dropped entirely.
 */
export function buildFeed({
  warehouses = [],
  items,
  pulledAt,
  organizationId,
  system = "zoho-inventory",
  ignoreNames = [],
  ignoreLocations = ["Dropship"],
  unmapped = false,
}) {
  const pulled = iso(pulledAt, new Date().toISOString());
  const ignoredNames = new Set(ignoreNames.map((name) => String(name).trim()).filter(Boolean));
  const ignoredLocations = new Set(ignoreLocations.map((name) => normalizeLocationName(name)));
  const byName = new Map();
  if (!unmapped) {
    for (const warehouse of warehouses) {
      const names = [warehouse.name, ...(warehouse.matchNames ?? [])];
      for (const name of names) byName.set(normalizeLocationName(name), warehouse);
    }
  }

  const skus = [];
  const seenSkus = new Set();
  const stockTotals = new Map();
  const modifiedAt = new Map();
  const unmappedWarehouses = new Map();
  let skippedZero = 0;
  let skippedIgnored = 0;

  items.forEach((item, index) => {
    const name = String(item.name ?? "").trim();
    if (ignoredNames.has(name)) {
      skippedIgnored += 1;
      return;
    }
    const parsed = parseItem(name, item.description ?? "");
    const skuCode = String(item.sku ?? "").trim() || `uncoded-${index + 1}`;
    const kept = [];
    for (const location of item.locations ?? []) {
      const units = Number(location.onHand);
      if (!(units > 0)) continue;
      const keyName = normalizeLocationName(location.name);
      if (!keyName || ignoredLocations.has(keyName)) continue;
      if (unmapped) {
        if (!unmappedWarehouses.has(keyName)) {
          unmappedWarehouses.set(keyName, {
            id: `loc-${unmappedWarehouses.size + 1}`,
            name: displayLocation(location.name),
            address: { line1: "Not mapped", city: "", state: "", zip: "" },
            lat: null,
            lng: null,
            mapped: false,
            region: "unmapped",
            regionLabel: "Not mapped",
          });
        }
        kept.push({ warehouse: unmappedWarehouses.get(keyName), units, lastModified: location.lastModified });
        continue;
      }
      const warehouse = byName.get(keyName);
      if (!warehouse) continue;
      kept.push({ warehouse, units, lastModified: location.lastModified });
    }
    if (kept.length === 0) {
      skippedZero += 1;
      return;
    }
    if (!seenSkus.has(skuCode)) {
      seenSkus.add(skuCode);
      skus.push({
        sku: skuCode,
        ...(item.zohoItemId ? { zohoItemId: String(item.zohoItemId) } : {}),
        name: name || skuCode,
        ...(item.description ? { description: String(item.description) } : {}),
        family: parsed.family,
        section: parsed.section,
        sectionLabel: parsed.sectionLabel,
        base: parsed.base,
        condition: parsed.condition,
        grade: parsed.grade,
        productType: parsed.productType,
        finish: parsed.finish,
        length: parsed.length,
        unit: String(item.unit || "PER NT"),
      });
    }
    for (const row of kept) {
      const key = `${skuCode}\n${row.warehouse.id}`;
      stockTotals.set(key, (stockTotals.get(key) ?? 0) + row.units);
      const when = iso(row.lastModified, "");
      if (!when) continue;
      const prev = modifiedAt.get(row.warehouse.id);
      if (!prev || when > prev) modifiedAt.set(row.warehouse.id, when);
    }
  });

  const stock = [...stockTotals.entries()].map(([key, unitsOnHand]) => {
    const [sku, warehouseId] = key.split("\n");
    return { sku, warehouseId, unitsOnHand };
  });

  const yardList = unmapped ? [...unmappedWarehouses.values()] : warehouses;
  const regions = [];
  const seenRegions = new Set();
  for (const warehouse of yardList) {
    if (!warehouse.region || seenRegions.has(warehouse.region)) continue;
    seenRegions.add(warehouse.region);
    regions.push({ id: warehouse.region, label: warehouse.regionLabel || warehouse.region });
  }

  return {
    schemaVersion: 1,
    generatedAt: pulled,
    source: {
      system,
      organizationId: String(organizationId ?? ""),
      lastSyncAt: pulled,
      status: "ok",
      message: null,
    },
    dimensions: {
      family: options(skus, "family", (id) => id, (a, b) => familyRank(a) - familyRank(b)),
      condition: options(skus, "condition", (id) => id, (a, b) => order(a, ["New", "Relay"]) - order(b, ["New", "Relay"])),
      section: options(skus, "section", (id) => id, (a, b) => Number(a) - Number(b)),
      grade: options(skus, "grade", (id) => id, (a, b) => order(a, ["R1", "R2", "R3"]) - order(b, ["R1", "R2", "R3"])),
      productType: options(skus, "productType", (id) => id, (a, b) => a.localeCompare(b)),
      finish: options(skus, "finish", (id) => id, (a, b) => order(a, ["Blank", "Drilled", "Mix"]) - order(b, ["Blank", "Drilled", "Mix"])),
      length: options(skus, "length", (id) => id, (a, b) => Number.parseFloat(a) - Number.parseFloat(b)),
      base: options(skus, "base", (id) => baseLabel(id), (a, b) => (baseInches(a) ?? 999) - (baseInches(b) ?? 999)),
      region: regions,
    },
    warehouses: yardList.map((warehouse) => ({
      id: warehouse.id,
      ...(warehouse.zohoWarehouseId ? { zohoWarehouseId: String(warehouse.zohoWarehouseId) } : {}),
      name: warehouse.name,
      address: {
        line1: warehouse.address?.line1 ?? "",
        city: warehouse.address?.city ?? "",
        state: warehouse.address?.state ?? "",
        zip: warehouse.address?.zip ?? "",
      },
      lat: warehouse.lat ?? null,
      lng: warehouse.lng ?? null,
      mapped: warehouse.mapped !== false && warehouse.lat != null && warehouse.lng != null,
      region: warehouse.region ?? "",
      tracksStock: true,
      lastSyncedAt: modifiedAt.get(warehouse.id) ?? pulled,
    })),
    skus,
    stock,
    diagnostics: { skippedZero, skippedIgnored },
  };
}

function displayLocation(name) {
  return String(name ?? "")
    .trim()
    .replace(/\s*\(warehouse\)\s*$/i, "")
    .trim();
}

function options(skus, field, labelFor, compare) {
  const ids = new Set();
  for (const sku of skus) {
    const raw = sku[field];
    ids.add(raw == null || raw === "" ? NONE : String(raw));
  }
  const specified = [...ids].filter((id) => id !== NONE).sort(compare);
  const list = specified.map((id) => ({ id, label: labelFor(id) }));
  if (ids.has(NONE)) list.push({ id: NONE, label: "—" });
  return list;
}

function order(value, list) {
  const index = list.indexOf(value);
  return index === -1 ? list.length : index;
}

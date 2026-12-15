import { PRODUCT_TYPE_ORDER, parseRailItem } from "./parse-rail-item.mjs";

function normalize(value) {
  return String(value ?? "").trim().toLowerCase();
}

function iso(value, fallback) {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toISOString();
}

/**
 * Turn parsed rail items plus the warehouse config into a schemaVersion 1 feed.
 * Stock comes from location on-hand quantities. Locations that are not in the
 * warehouse config are ignored. Zero quantities are omitted.
 */
export function buildFeed({ warehouses, items, pulledAt, organizationId, system = "zoho-inventory" }) {
  const pulled = iso(pulledAt, new Date().toISOString());
  const byName = new Map();
  for (const warehouse of warehouses) {
    const names = [warehouse.name, ...(warehouse.matchNames ?? [])];
    for (const name of names) byName.set(normalize(name), warehouse);
  }

  const skus = [];
  const seenSkus = new Set();
  const stockTotals = new Map();
  const modifiedAt = new Map();

  items.forEach((item, index) => {
    const parsed = parseRailItem(item);
    if (!parsed.railBase || !parsed.condition) return;
    const skuCode = String(item.sku ?? "").trim() || `uncoded-${index + 1}`;
    if (!seenSkus.has(skuCode)) {
      seenSkus.add(skuCode);
      skus.push({
        sku: skuCode,
        ...(item.zohoItemId ? { zohoItemId: String(item.zohoItemId) } : {}),
        name: String(item.name ?? skuCode),
        ...(item.description ? { description: String(item.description) } : {}),
        railBase: parsed.railBase,
        condition: parsed.condition,
        productType: parsed.productType,
        length: parsed.length,
        relayGrade: parsed.relayGrade,
        unit: "PER NT",
      });
    }

    for (const location of item.locations ?? []) {
      const warehouse = byName.get(normalize(location.name));
      const units = Number(location.onHand);
      if (!warehouse || !(units > 0)) continue;
      const key = `${skuCode}\n${warehouse.id}`;
      stockTotals.set(key, (stockTotals.get(key) ?? 0) + units);
      const when = iso(location.lastModified, "");
      if (!when) continue;
      const prev = modifiedAt.get(warehouse.id);
      if (!prev || when > prev) modifiedAt.set(warehouse.id, when);
    }
  });

  const stock = [...stockTotals.entries()].map(([key, unitsOnHand]) => {
    const [sku, warehouseId] = key.split("\n");
    return { sku, warehouseId, unitsOnHand };
  });

  const usedBases = unique(skus.map((sku) => sku.railBase)).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const usedTypes = unique(skus.map((sku) => sku.productType)).sort(
    (a, b) => PRODUCT_TYPE_ORDER.indexOf(a) - PRODUCT_TYPE_ORDER.indexOf(b) || a.localeCompare(b),
  );
  const usedLengths = unique(skus.map((sku) => sku.length).filter(Boolean)).sort((a, b) => Number(a) - Number(b));
  const regions = [];
  const seenRegions = new Set();
  for (const warehouse of warehouses) {
    if (!warehouse.region || seenRegions.has(warehouse.region)) continue;
    seenRegions.add(warehouse.region);
    regions.push({ id: warehouse.region, label: warehouse.regionLabel || warehouse.region });
  }

  const typeLabels = new Map(skus.map((sku) => [sku.productType, labelForType(sku.productType)]));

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
      railBase: usedBases.map((id) => ({ id, label: id })),
      condition: [
        { id: "new", label: "New" },
        { id: "relay", label: "Relay" },
      ],
      productType: usedTypes.map((id) => ({ id, label: typeLabels.get(id) ?? id })),
      region: regions,
      length: usedLengths.map((id) => ({ id, label: id })),
    },
    warehouses: warehouses.map((warehouse) => ({
      id: warehouse.id,
      ...(warehouse.zohoWarehouseId ? { zohoWarehouseId: String(warehouse.zohoWarehouseId) } : {}),
      name: warehouse.name,
      address: {
        line1: warehouse.address.line1,
        city: warehouse.address.city,
        state: warehouse.address.state,
        zip: warehouse.address.zip,
      },
      lat: warehouse.lat,
      lng: warehouse.lng,
      region: warehouse.region,
      tracksStock: true,
      lastSyncedAt: modifiedAt.get(warehouse.id) ?? pulled,
    })),
    skus,
    stock,
  };
}

function unique(values) {
  return [...new Set(values)];
}

function labelForType(id) {
  const labels = {
    standard: "Standard",
    "iq-blank": "IQ Blank",
    "iq-f-blank": "IQ-F Blank",
    "head-hardened": "Head Hardened",
    drilled: "Drilled",
    mix: "MIX",
    ntbp: "NTBP",
    comp: "COMP",
    other: "Other",
  };
  return labels[id] ?? id;
}

import { feedSchema, type Feed, type WarehouseConfig } from "./schema";

async function readJson(url: string) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    const error = new Error(`Request failed (${response.status})`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return response.json() as Promise<unknown>;
}

export async function loadWarehouseConfig(): Promise<WarehouseConfig | null> {
  for (const url of ["/config/warehouses.json", "/config/warehouses.example.json"]) {
    try {
      const payload = (await readJson(url)) as WarehouseConfig;
      if (Array.isArray(payload?.warehouses)) return payload;
    } catch {
      /* try the example file */
    }
  }
  return null;
}

function enrich(feed: Feed, config: WarehouseConfig | null): Feed {
  if (!config) return feed;
  const byId = new Map(config.warehouses.map((warehouse) => [warehouse.id, warehouse]));
  return {
    ...feed,
    warehouses: feed.warehouses.map((warehouse) => {
      const extra = byId.get(warehouse.id);
      if (!extra) return warehouse;
      return {
        ...warehouse,
        name: warehouse.name || extra.name,
        lat: Number.isFinite(warehouse.lat) ? warehouse.lat : extra.lat,
        lng: Number.isFinite(warehouse.lng) ? warehouse.lng : extra.lng,
        address: warehouse.address?.line1 ? warehouse.address : extra.address,
        region: warehouse.region || extra.region,
      };
    }),
  };
}

export async function fetchInventory(): Promise<{ feed: Feed; example: boolean }> {
  let payload: unknown;
  let example = false;
  try {
    payload = await readJson("/data/inventory.json");
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status !== 404) throw error;
    payload = await readJson("/data/inventory.example.json");
    example = true;
  }
  const parsed = feedSchema.safeParse(payload);
  if (!parsed.success) throw new Error("Inventory feed did not match the expected schema");
  const config = await loadWarehouseConfig();
  return { feed: enrich(parsed.data, config), example };
}

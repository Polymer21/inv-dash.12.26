export const NONE: string;

export type MetricFilters = {
  family?: string[] | null;
  condition?: string[] | null;
  section?: string[] | null;
  grade?: string[] | null;
  productType?: string[] | null;
  finish?: string[] | null;
  length?: string[] | null;
  base?: string[] | null;
  region?: string[] | null;
};

export type StockRow = { sku: string; warehouseId: string; unitsOnHand: number };

export type BreakdownRow = { id: string; label: string; units: number; pct: number };

export type WarehouseStats = {
  units: number;
  skuCount: number;
  topTypes: BreakdownRow[];
  bySection: BreakdownRow[];
  byBase: BreakdownRow[];
  byCondition: BreakdownRow[];
  byProductType: BreakdownRow[];
  rows: StockRow[];
};

export type Kpis = {
  units: number;
  allUnits: number;
  warehouses: number;
  allWarehouses: number;
  productTypes: number;
  allProductTypes: number;
  skus: number;
  allSkus: number;
};

export function indexFeed<F>(feed: F): { feed: F };
export function kpis(index: unknown, filters: MetricFilters): Kpis;
export function optionCounts(index: unknown, filters: MetricFilters, dimension: string): Map<string, number>;
export function warehouseStats(index: unknown, filters: MetricFilters, warehouseId: string): WarehouseStats;
export function visibleWarehouses<W extends { id: string }>(index: { feed: { warehouses: W[] } }, filters: MetricFilters): W[];
export function matchingStock(index: unknown, filters: MetricFilters): StockRow[];

import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { indexFeed, kpis, matchingStock, optionCounts, visibleWarehouses, warehouseStats } from "../../../shared/metrics.mjs";
import { Icon, WarningIcon } from "../../components/Icons";
import { downloadCsv, toCsv } from "../../lib/csv";
import { useInventoryFeed } from "../../lib/useFeed";
import {
  filtersFromParams,
  filtersToParams,
  toMetricFilters,
  toggleAdded,
  togglePinned,
  type FilterState,
} from "../../lib/filters";
import { formatDataAsOf, formatSynced, formatUnits } from "../../lib/format";
import type { Feed } from "../../lib/schema";
import { useShell } from "../../shell/ShellContext";
import { Drawer } from "./Drawer";
import { MapView } from "./MapView";
import { SlicerRail } from "./SlicerRail";

type DimensionKey = "railBase" | "condition" | "productType" | "region" | "length";

export function InventoryDashboard() {
  const { phase, feed, error, now, refreshing, refresh } = useInventoryFeed();
  const { setActions } = useShell();
  const [params, setParams] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const closeDrawer = useCallback(() => setSelectedId(null), []);

  const filters = useMemo(() => (feed ? filtersFromParams(params, feed) : null), [feed, params]);
  const index = useMemo(() => (feed ? indexFeed(feed) : null), [feed]);
  const metric = useMemo(() => (filters ? toMetricFilters(filters) : null), [filters]);

  const summary = useMemo(() => (index && metric ? kpis(index, metric) : null), [index, metric]);
  const counts = useMemo(() => {
    if (!index || !metric) return null;
    return {
      railBase: optionCounts(index, metric, "railBase"),
      condition: optionCounts(index, metric, "condition"),
      productType: optionCounts(index, metric, "productType"),
      region: optionCounts(index, metric, "region"),
      length: optionCounts(index, metric, "length"),
    };
  }, [index, metric]);
  const mapWarehouses = useMemo(() => {
    if (!index || !metric) return [];
    return visibleWarehouses(index, metric).map((warehouse) => {
      const stats = warehouseStats(index, metric, warehouse.id);
      return { warehouse, units: stats.units, skuCount: stats.skuCount, topTypes: stats.topTypes };
    });
  }, [index, metric]);

  const replaceFilters = useCallback(
    (next: FilterState) => {
      setParams((current) => filtersToParams(current, next), { replace: true });
    },
    [setParams],
  );

  const reset = useCallback(() => {
    if (!filters) return;
    replaceFilters({
      railBase: null,
      condition: null,
      productType: null,
      region: null,
      length: null,
      added: filters.added,
    });
  }, [filters, replaceFilters]);

  const clearAll = useCallback(() => {
    if (!filters) return;
    replaceFilters({ ...filters, railBase: null, condition: null, productType: null, region: null, length: null });
  }, [filters, replaceFilters]);

  const exportRows = useCallback(() => {
    if (!feed || !index || !metric) return;
    const rows = matchingStock(index, metric).map((row) => {
      const sku = feed.skus.find((entry) => entry.sku === row.sku);
      const warehouse = feed.warehouses.find((entry) => entry.id === row.warehouseId);
      return {
        sku: row.sku,
        name: sku?.name ?? "",
        warehouse: warehouse?.name ?? "",
        rail_base: labelOf(feed, "railBase", sku?.railBase ?? ""),
        condition: labelOf(feed, "condition", sku?.condition ?? ""),
        product_type: labelOf(feed, "productType", sku?.productType ?? ""),
        length: sku?.length ?? "",
        units_on_hand: row.unitsOnHand,
        unit: sku?.unit ?? "",
      };
    });
    downloadCsv("inventory.csv", toCsv(rows));
  }, [feed, index, metric]);

  useLayoutEffect(() => {
    setActions(
      <HeaderActions
        feed={feed}
        phase={phase}
        error={error}
        now={now}
        refreshing={refreshing}
        onRefresh={refresh}
        onReset={reset}
        onExport={exportRows}
      />,
    );
    return () => setActions(null);
  }, [error, exportRows, feed, now, phase, refresh, refreshing, reset, setActions]);

  useLayoutEffect(() => {
    if (!selectedId) return;
    if (!mapWarehouses.some((entry) => entry.warehouse.id === selectedId)) setSelectedId(null);
  }, [mapWarehouses, selectedId]);

  const onToggle = (dimension: DimensionKey, id: string) => {
    if (!feed || !filters) return;
    const allIds = (feed.dimensions[dimension] ?? []).map((entry) => entry.id);
    const added = dimension === "region" || dimension === "length";
    const nextValue = added
      ? toggleAdded(filters[dimension], id, allIds)
      : togglePinned(filters[dimension], id, allIds, dimension === "condition");
    replaceFilters({ ...filters, [dimension]: nextValue });
  };

  const onAdd = (id: string) => {
    if (!filters || filters.added.includes(id)) return;
    replaceFilters({ ...filters, added: [...filters.added, id] });
  };

  const onRemove = (id: string) => {
    if (!filters) return;
    replaceFilters({
      ...filters,
      added: filters.added.filter((entry) => entry !== id),
      ...(id === "region" ? { region: null } : {}),
      ...(id === "length" ? { length: null } : {}),
    });
  };

  const onReorder = (from: string, to: string) => {
    if (!filters || from === to) return;
    const next = filters.added.filter((entry) => entry !== from);
    const indexAt = next.indexOf(to);
    if (indexAt < 0) return;
    next.splice(indexAt, 0, from);
    replaceFilters({ ...filters, added: next });
  };

  if (!feed || !filters || !counts || !summary || phase === "loading") {
    return (
      <>
        <aside className="rail" aria-hidden="true">
          <div className="skel" />
          <div className="skel" />
          <div className="skel" />
        </aside>
        <section className="stage">
          {phase === "error" ? <div className="banner">Can’t reach data source. Refresh to try again.</div> : null}
          <KpiSkeleton />
          <div className="map-card" />
        </section>
      </>
    );
  }

  const chips = chipModels(feed, filters);
  const selected = feed.warehouses.find((warehouse) => warehouse.id === selectedId) ?? null;
  const selectedStats = selected && index && metric ? warehouseStats(index, metric, selected.id) : null;

  return (
    <>
      <SlicerRail
        feed={feed}
        filters={filters}
        counts={counts}
        onToggle={onToggle}
        onAdd={onAdd}
        onRemove={onRemove}
        onReorder={onReorder}
      />
      <section className="stage">
        <div className="kpis">
          <Kpi label="Total units" value={formatUnits(summary.units)} context={`of ${formatUnits(summary.allUnits)} total`} />
          <Kpi label="Warehouses with stock" value={formatUnits(summary.warehouses)} context={`of ${formatUnits(summary.allWarehouses)} warehouses`} />
          <Kpi label="Product types in view" value={formatUnits(summary.productTypes)} context={`of ${formatUnits(summary.allProductTypes)} types`} />
          <Kpi label="SKUs in view" value={formatUnits(summary.skus)} context={`of ${formatUnits(summary.allSkus)} SKUs`} />
        </div>
        <div className="chips">
          <div className="chip-list">
            {chips.map((chip) => (
              <span className="chip" key={chip.dimension}>
                {chip.label}
                <button type="button" aria-label={`Remove ${chip.title} filter`} onClick={() => replaceFilters({ ...filters, [chip.dimension]: null })}>
                  <Icon name="x" size={14} />
                </button>
              </span>
            ))}
          </div>
          {chips.length > 0 ? (
            <div className="chip-meta">
              <span>Filters · {chips.length}</span>
              <span className="vdiv" />
              <button type="button" className="linkish" onClick={clearAll}>
                Clear all
              </button>
            </div>
          ) : null}
        </div>
        <MapView
          warehouses={mapWarehouses}
          selectedId={selectedId}
          onSelect={(id) => setSelectedId((current) => (current === id ? null : id))}
          onClear={clearAll}
          empty={mapWarehouses.length === 0}
        />
        {selected && selectedStats ? (
          <Drawer feed={feed} warehouse={selected} stats={selectedStats} onClose={closeDrawer} />
        ) : null}
      </section>
    </>
  );
}

function Kpi({ label, value, context }: { label: string; value: string; context: string }) {
  return (
    <article className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value num">{value}</div>
      <div className="kpi-context">{context}</div>
    </article>
  );
}

function KpiSkeleton() {
  return (
    <div className="kpis" aria-hidden="true">
      {[0, 1, 2, 3].map((item) => (
        <article className="kpi" key={item}>
          <div className="skel short" />
          <div className="skel" />
          <div className="skel tiny" />
        </article>
      ))}
    </div>
  );
}

function HeaderActions({
  feed,
  phase,
  error,
  now,
  refreshing,
  onRefresh,
  onReset,
  onExport,
}: {
  feed: Feed | null;
  phase: "loading" | "ready" | "error";
  error: boolean;
  now: number;
  refreshing: boolean;
  onRefresh: () => void;
  onReset: () => void;
  onExport: () => void;
}) {
  const ready = phase === "ready" && feed != null;
  return (
    <>
      <span className="as-of">{ready ? `Data as of ${formatDataAsOf(feed.source.lastSyncAt)}` : "Data as of —"}</span>
      {error || phase === "error" ? (
        <span className="pill pill-error">
          <WarningIcon />
          Can’t reach data source
        </span>
      ) : (
        <span className="pill">
          <span className="dot" />
          {ready ? formatSynced(feed.source.lastSyncAt, now) : "Loading data"}
        </span>
      )}
      <button type="button" className="btn" onClick={onRefresh} disabled={refreshing}>
        <Icon name="refresh" />
        Refresh
      </button>
      <button type="button" className="btn" onClick={onReset} disabled={!ready}>
        <Icon name="reset" />
        Reset filters
      </button>
      <button type="button" className="btn btn-primary" onClick={onExport} disabled={!ready}>
        <Icon name="download" />
        Export
      </button>
    </>
  );
}

function chipModels(feed: Feed, filters: FilterState) {
  const chips: Array<{ dimension: DimensionKey; title: string; label: string }> = [];
  const push = (dimension: DimensionKey, title: string, selection: string[] | null, options: Array<{ id: string; label: string }>) => {
    if (selection == null || selection.length === options.length) return;
    const labels = selection.map((id) => options.find((option) => option.id === id)?.label ?? id);
    const summary = labels.length === 0 ? "none" : labels.length <= 2 ? labels.join(", ") : `${labels.length} selected`;
    chips.push({ dimension, title, label: `${title}: ${summary}` });
  };
  push("railBase", "Rail base", filters.railBase, feed.dimensions.railBase);
  push("condition", "Condition", filters.condition, feed.dimensions.condition);
  push("productType", "Product type", filters.productType, feed.dimensions.productType);
  if (filters.added.includes("region")) push("region", "Region", filters.region, feed.dimensions.region);
  if (filters.added.includes("length")) push("length", "Length", filters.length, feed.dimensions.length ?? []);
  return chips;
}

function labelOf(feed: Feed, dimension: "railBase" | "condition" | "productType", id: string) {
  return feed.dimensions[dimension].find((entry) => entry.id === id)?.label ?? id;
}

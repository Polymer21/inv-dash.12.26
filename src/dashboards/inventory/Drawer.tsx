import { useEffect, useMemo, useRef, useState } from "react";
import type { warehouseStats } from "../../../shared/metrics.mjs";
import { Icon } from "../../components/Icons";
import { formatAddress, formatUnits, formatUpdated } from "../../lib/format";
import type { Feed, Warehouse } from "../../lib/schema";

type Stats = ReturnType<typeof warehouseStats>;
type SortKey = "sku" | "railBase" | "condition" | "units";
type SortDir = "asc" | "desc";

const CAPTION: Record<SortKey, Record<SortDir, string>> = {
  units: { asc: "Sorted by units, low to high", desc: "Sorted by units, high to low" },
  sku: { asc: "Sorted by SKU, A to Z", desc: "Sorted by SKU, Z to A" },
  railBase: { asc: "Sorted by rail base, A to Z", desc: "Sorted by rail base, Z to A" },
  condition: { asc: "Sorted by condition, A to Z", desc: "Sorted by condition, Z to A" },
};

export function Drawer({
  feed,
  warehouse,
  stats,
  onClose,
}: {
  feed: Feed;
  warehouse: Warehouse;
  stats: Stats;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "units", dir: "desc" });

  useEffect(() => {
    setSort({ key: "units", dir: "desc" });
  }, [warehouse.id]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [warehouse.id, onClose]);

  const rows = useMemo(() => {
    const totals = new Map<string, number>();
    for (const row of stats.rows) totals.set(row.sku, (totals.get(row.sku) ?? 0) + row.unitsOnHand);
    const built = [...totals.entries()].map(([skuCode, units]) => {
      const sku = feed.skus.find((entry) => entry.sku === skuCode);
      return {
        sku: skuCode,
        railBase: labelOf(feed, "railBase", sku?.railBase ?? ""),
        condition: labelOf(feed, "condition", sku?.condition ?? ""),
        units,
      };
    });
    const sign = sort.dir === "asc" ? 1 : -1;
    built.sort((a, b) => {
      if (sort.key === "units") return (a.units - b.units) * sign || a.sku.localeCompare(b.sku);
      return a[sort.key].localeCompare(b[sort.key]) * sign || b.units - a.units;
    });
    return built;
  }, [feed, stats.rows, sort]);

  const toggleSort = (key: SortKey) => {
    setSort((current) => {
      if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
      return { key, dir: key === "units" ? "desc" : "asc" };
    });
  };

  return (
    <aside className="drawer" role="dialog" aria-label={warehouse.name}>
      <div className="drawer-head">
        <div className="drawer-titles">
          <div className="drawer-name">{warehouse.name}</div>
          <div className="drawer-addr">{formatAddress(warehouse.address)}</div>
          <div className="drawer-updated">{formatUpdated(warehouse.lastSyncedAt)}</div>
        </div>
        <button ref={closeRef} type="button" className="close-btn" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="unit-stats">
        <div>
          <div className="drawer-total num">{formatUnits(stats.units)}</div>
          <div className="drawer-total-label">filtered units at this warehouse</div>
        </div>
        <div className="groups">
          <Breakdown title="By rail base" rows={stats.byRailBase} />
          <Breakdown title="By condition" rows={stats.byCondition} />
          <Breakdown title="By product type" rows={stats.byProductType} />
        </div>
      </div>
      <div className="sku-block">
        <div className="sku-title">
          <h3>SKUs · {rows.length}</h3>
          <span>{CAPTION[sort.key][sort.dir]}</span>
        </div>
        <div className="sku-table">
          <div className="sku-head" role="row">
            <SortButton label="SKU" active={sort.key === "sku"} dir={sort.dir} align="left" onClick={() => toggleSort("sku")} />
            <SortButton label="Rail base" active={sort.key === "railBase"} dir={sort.dir} align="left" onClick={() => toggleSort("railBase")} />
            <SortButton label="Condition" active={sort.key === "condition"} dir={sort.dir} align="left" onClick={() => toggleSort("condition")} />
            <SortButton label="Units" active={sort.key === "units"} dir={sort.dir} align="right" onClick={() => toggleSort("units")} />
          </div>
          <div className="sku-body">
            {rows.map((row) => (
              <div className="sku-row" key={row.sku} role="row">
                <span>{row.sku}</span>
                <span>{row.railBase}</span>
                <span>{row.condition}</span>
                <span className="right num">{formatUnits(row.units)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}

function Breakdown({ title, rows }: { title: string; rows: Stats["byRailBase"] }) {
  if (rows.length === 0) return null;
  return (
    <section className="group">
      <h3>{title}</h3>
      {rows.map((row) => (
        <div className="brow" key={row.id}>
          <div className="brow-top">
            <span>{row.label}</span>
            <span className="num">
              {formatUnits(row.units)} · {row.pct}%
            </span>
          </div>
          <div className="track">
            <span style={{ width: `${row.pct}%` }} />
          </div>
        </div>
      ))}
    </section>
  );
}

function SortButton({
  label,
  active,
  dir,
  align,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  align: "left" | "right";
  onClick: () => void;
}) {
  return (
    <div className={align === "right" ? "right" : undefined}>
      <button type="button" className={active ? "active" : undefined} onClick={onClick} aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}>
        {label}
        {active ? (
          <span className={dir === "asc" ? "sort-icon asc" : "sort-icon"}>
            <Icon name="sort" size={14} />
          </span>
        ) : null}
      </button>
    </div>
  );
}

function labelOf(feed: Feed, dimension: "railBase" | "condition" | "productType", id: string) {
  return feed.dimensions[dimension].find((entry) => entry.id === id)?.label ?? id;
}

import { useEffect, useMemo, useRef, useState } from "react";
import type { warehouseStats } from "../../../shared/metrics.mjs";
import { Icon } from "../../components/Icons";
import { formatAddress, formatUnits, formatUpdated } from "../../lib/format";
import { baseInches, baseLabel } from "../../lib/railBaseWidth";
import type { Feed, Warehouse } from "../../lib/schema";

type Stats = ReturnType<typeof warehouseStats>;
type SortKey = "sku" | "family" | "condition" | "section" | "base" | "units";
type SortDir = "asc" | "desc";

const CAPTION: Record<SortKey, Record<SortDir, string>> = {
  units: { asc: "Sorted by units, low to high", desc: "Sorted by units, high to low" },
  sku: { asc: "Sorted by SKU, A to Z", desc: "Sorted by SKU, Z to A" },
  family: { asc: "Sorted by family, A to Z", desc: "Sorted by family, Z to A" },
  condition: { asc: "Sorted by condition, A to Z", desc: "Sorted by condition, Z to A" },
  section: { asc: "Sorted by section, low to high", desc: "Sorted by section, high to low" },
  base: { asc: "Sorted by base, narrow to wide", desc: "Sorted by base, wide to narrow" },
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
        family: sku?.family ?? "—",
        condition: sku?.condition ?? "—",
        section: sku?.section == null ? "—" : String(sku.section),
        sectionSort: sku?.section ?? Number.POSITIVE_INFINITY,
        base: baseLabel(sku?.base),
        baseSort: baseInches(sku?.base) ?? Number.POSITIVE_INFINITY,
        units,
      };
    });
    const sign = sort.dir === "asc" ? 1 : -1;
    built.sort((a, b) => {
      if (sort.key === "units") return (a.units - b.units) * sign || a.sku.localeCompare(b.sku);
      if (sort.key === "section") return (a.sectionSort - b.sectionSort) * sign || b.units - a.units;
      if (sort.key === "base") return (a.baseSort - b.baseSort) * sign || b.units - a.units;
      const left = a[sort.key];
      const right = b[sort.key];
      if (typeof left !== "string" || typeof right !== "string") return b.units - a.units;
      return left.localeCompare(right) * sign || b.units - a.units;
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
          <div className="drawer-addr">{warehouse.mapped === false ? "Not mapped" : formatAddress(warehouse.address)}</div>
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
          <Breakdown title="By section" rows={stats.bySection} />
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
            <SortButton label="Family" active={sort.key === "family"} dir={sort.dir} align="left" onClick={() => toggleSort("family")} />
            <SortButton label="Condition" active={sort.key === "condition"} dir={sort.dir} align="left" onClick={() => toggleSort("condition")} />
            <SortButton label="Section" active={sort.key === "section"} dir={sort.dir} align="left" onClick={() => toggleSort("section")} />
            <SortButton label="Base" active={sort.key === "base"} dir={sort.dir} align="left" onClick={() => toggleSort("base")} />
            <SortButton label="Units" active={sort.key === "units"} dir={sort.dir} align="right" onClick={() => toggleSort("units")} />
          </div>
          <div className="sku-body">
            {rows.map((row) => (
              <div className="sku-row" key={row.sku} role="row">
                <span>{row.sku}</span>
                <span>{row.family}</span>
                <span>{row.condition}</span>
                <span>{row.section}</span>
                <span>{row.base}</span>
                <span className="right num">{formatUnits(row.units)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}

function Breakdown({ title, rows }: { title: string; rows: Stats["bySection"] }) {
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


import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icons";
import {
  ADDABLE,
  isChecked,
  type FilterState,
} from "../../lib/filters";
import { formatUnits } from "../../lib/format";
import type { Feed } from "../../lib/schema";

type DimensionKey = "railBase" | "condition" | "productType" | "region" | "length";

type Props = {
  feed: Feed;
  filters: FilterState;
  counts: Record<DimensionKey, Map<string, number>>;
  onToggle: (dimension: DimensionKey, id: string) => void;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
  onReorder: (from: string, to: string) => void;
};

const PINNED: Array<{ id: DimensionKey; label: string; search?: string }> = [
  { id: "railBase", label: "Rail base", search: "Search rail base" },
  { id: "condition", label: "Condition" },
  { id: "productType", label: "Product type" },
];

export function SlicerRail({ feed, filters, counts, onToggle, onAdd, onRemove, onReorder }: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  const popId = useId();
  const added = filters.added;
  const remaining = ADDABLE.filter((entry) => !added.includes(entry.id));

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!popRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <aside className="rail" aria-label="Slicers">
      <div>
        <div className="rail-title">Slicers</div>
        <div className="rail-meta">
          3 pinned · {added.length} added
        </div>
      </div>
      {PINNED.map((slicer) => (
        <SlicerCard
          key={slicer.id}
          feed={feed}
          slicerId={slicer.id}
          label={slicer.label}
          mode="pinned"
          search={slicer.search}
          query={slicer.search ? query : ""}
          onQuery={slicer.search ? setQuery : undefined}
          filters={filters}
          counts={counts[slicer.id]}
          onToggle={onToggle}
        />
      ))}
      {added.map((id) => {
        const meta = ADDABLE.find((entry) => entry.id === id);
        if (!meta) return null;
        return (
          <SlicerCard
            key={id}
            feed={feed}
            slicerId={id as DimensionKey}
            label={meta.label}
            mode="added"
            filters={filters}
            counts={counts[id as DimensionKey]}
            onToggle={onToggle}
            onRemove={() => onRemove(id)}
            onReorder={onReorder}
          />
        );
      })}
      <div className="add-wrap" ref={popRef}>
        <button
          type="button"
          className="add-slicer"
          aria-expanded={open}
          aria-controls={popId}
          onClick={() => setOpen((value) => !value)}
        >
          <Icon name="plus" />
          Add slicer
        </button>
        {open ? (
          <div className="popover" id={popId} role="menu">
            {remaining.length === 0 ? (
              <p>All available slicers are already on the rail.</p>
            ) : (
              remaining.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onAdd(entry.id);
                    setOpen(false);
                  }}
                >
                  {entry.label}
                </button>
              ))
            )}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

function SlicerCard({
  feed,
  slicerId,
  label,
  mode,
  search,
  query = "",
  onQuery,
  filters,
  counts,
  onToggle,
  onRemove,
  onReorder,
}: {
  feed: Feed;
  slicerId: DimensionKey;
  label: string;
  mode: "pinned" | "added";
  search?: string;
  query?: string;
  onQuery?: (value: string) => void;
  filters: FilterState;
  counts: Map<string, number>;
  onToggle: (dimension: DimensionKey, id: string) => void;
  onRemove?: () => void;
  onReorder?: (from: string, to: string) => void;
}) {
  const options = (feed.dimensions[slicerId] ?? []).filter((option) => (counts.get(option.id) ?? 0) > 0);
  const shown = options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase()));
  const selection = filters[slicerId];
  const selectedCount = options.filter((option) => isChecked(mode, selection, option.id)).length;
  const [dragOver, setDragOver] = useState(false);

  return (
    <section
      className={`slicer${dragOver ? " dragging" : ""}`}
      onDragOver={(event) => {
        if (!onReorder) return;
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        if (!onReorder) return;
        event.preventDefault();
        setDragOver(false);
        const from = event.dataTransfer.getData("text/plain");
        if (from) onReorder(from, slicerId);
      }}
    >
      <div className="slicer-head">
        {mode === "added" ? (
          <button
            type="button"
            className="icon-btn drag"
            draggable
            aria-label={`Reorder ${label}`}
            onDragStart={(event) => {
              event.dataTransfer.setData("text/plain", slicerId);
              event.dataTransfer.effectAllowed = "move";
            }}
          >
            <Icon name="drag" />
          </button>
        ) : null}
        <div className="slicer-name">
          {mode === "added" && selectedCount === 0 ? label : `${label} · ${selectedCount}`}
        </div>
        {mode === "pinned" ? <span className="pinned">Pinned</span> : null}
        {mode === "added" && onRemove ? (
          <button type="button" className="icon-btn" aria-label={`Remove ${label} slicer`} onClick={onRemove}>
            <Icon name="remove" />
          </button>
        ) : null}
      </div>
      {search && onQuery ? (
        <label className="search">
          <Icon name="search" />
          <input value={query} placeholder={search} onChange={(event) => onQuery(event.target.value)} aria-label={search} />
        </label>
      ) : null}
      {slicerId === "condition" ? (
        <div className="segments" role="group" aria-label="Condition">
          {shown.map((option) => {
            const pressed = isChecked(mode, selection, option.id);
            return (
              <button key={option.id} type="button" aria-pressed={pressed} onClick={() => onToggle(slicerId, option.id)}>
                {option.label}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="options">
          {shown.map((option) => {
            const checked = isChecked(mode, selection, option.id);
            return (
              <label key={option.id} className="option">
                <input type="checkbox" checked={checked} onChange={() => onToggle(slicerId, option.id)} />
                <span className="opt-label">{option.label}</span>
                <span className="opt-count num">{formatUnits(counts.get(option.id) ?? 0)}</span>
              </label>
            );
          })}
        </div>
      )}
    </section>
  );
}

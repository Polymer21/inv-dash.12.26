import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { geoAlbersUsa, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { zoomIdentity, type ZoomTransform } from "d3-zoom";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import atlas from "us-atlas/states-10m.json";
import anchorUrl from "../../assets/icons/tooltip-anchor.svg";
import { bubbleDiameter, legendValues } from "../../../shared/scale.mjs";
import { formatAddress, formatUnits } from "../../lib/format";
import type { Warehouse } from "../../lib/schema";

export type MapWarehouse = {
  warehouse: Warehouse;
  units: number;
  skuCount: number;
  topTypes: Array<{ id: string; label: string; units: number }>;
};

type Props = {
  warehouses: MapWarehouse[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClear: () => void;
  empty: boolean;
};

const topology = atlas as unknown as Topology<{ states: GeometryCollection }>;
const states = feature(topology, topology.objects.states);
const lower48 = {
  type: "FeatureCollection" as const,
  features: states.features.filter((shape) => !["02", "15"].includes(String(shape.id).padStart(2, "0"))),
};

/** Width-fit the lower 48 and pin it to the top of the card so the coasts sit near the edges. */
function fitLower48(width: number) {
  const side = 4;
  const top = 6;
  const inner = Math.max(10, width - side * 2);
  const projection = geoAlbersUsa();
  projection.fitExtent(
    [
      [0, 0],
      [inner, inner],
    ],
    lower48 as GeoPermissibleObjects,
  );
  const bounds = geoPath(projection).bounds(lower48 as GeoPermissibleObjects);
  const translate = projection.translate();
  projection.translate([translate[0] + (side - bounds[0][0]), translate[1] + (top - bounds[0][1])]);
  return projection;
}

export function MapView({ warehouses, selectedId, onSelect, onClear, empty }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0, focusX: 0, focusY: 0 });
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [tipHeight, setTipHeight] = useState(200);

  useLayoutEffect(() => {
    const node = hostRef.current;
    if (!node) return;
    const measure = () => {
      const card = node.getBoundingClientRect();
      const drawer = node.closest(".stage")?.querySelector(".drawer");
      const visibleRight = drawer ? Math.min(card.right, drawer.getBoundingClientRect().left) : card.right;
      setSize({
        width: node.clientWidth,
        height: node.clientHeight,
        focusX: Math.max(48, (visibleRight - card.left) / 2),
        focusY: node.clientHeight / 2,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [selectedId]);

  const projection = useMemo(() => (size.width > 0 ? fitLower48(size.width) : geoAlbersUsa()), [size.width]);

  const path = useMemo(() => geoPath(projection), [projection]);
  const zoom = useMemo(() => {
    if (!selectedId || size.width === 0) return zoomIdentity;
    const selected = warehouses.find((entry) => entry.warehouse.id === selectedId);
    const point = selected ? projectWarehouse(projection, selected.warehouse) : null;
    if (!point) return zoomIdentity;
    const scale = 2;
    return zoomIdentity.translate(size.focusX - scale * point[0], size.focusY - scale * point[1]).scale(scale);
  }, [projection, selectedId, size.focusX, size.focusY, size.width, warehouses]);
  const uMax = warehouses.reduce((max, entry) => Math.max(max, entry.units), 0);
  const ordered = [...warehouses].sort((a, b) => b.units - a.units);
  const hovered = warehouses.find((entry) => entry.warehouse.id === hoverId) ?? null;
  const legend = legendValues(uMax);

  return (
    <div className="map-card" ref={hostRef}>
      {size.width > 0 ? (
        <svg className="map-svg" role="img" aria-label="United States map">
          <g className="map-zoom" style={{ transform: cssZoom(zoom) }}>
            {states.features.map((shape) => (
              <path key={String(shape.id)} d={path(shape) ?? ""} fill="var(--color-map-land)" />
            ))}
          </g>
        </svg>
      ) : null}
      {ordered.map((entry, index) => {
        const point = projectWarehouse(projection, entry.warehouse);
        if (!point) return null;
        const diameter = bubbleDiameter(entry.units, uMax);
        const dimmed = hovered != null && hovered.warehouse.id !== entry.warehouse.id;
        const selected = selectedId === entry.warehouse.id;
        const hoveredThis = hovered?.warehouse.id === entry.warehouse.id;
        const [x, y] = zoom.apply(point);
        return (
          <div key={entry.warehouse.id}>
            <button
              type="button"
              className={`bubble-btn${dimmed ? " dim" : ""}`}
              style={{
                left: x,
                top: y,
                width: Math.max(44, diameter),
                height: Math.max(44, diameter),
                zIndex: hoveredThis || selected ? 30 : index + 1,
              }}
              aria-label={`${entry.warehouse.name}, ${formatUnits(entry.units)} units`}
              aria-describedby={hoveredThis ? "warehouse-tooltip" : undefined}
              onMouseEnter={() => setHoverId(entry.warehouse.id)}
              onMouseLeave={() => setHoverId((current) => (current === entry.warehouse.id ? null : current))}
              onFocus={() => setHoverId(entry.warehouse.id)}
              onBlur={() => setHoverId((current) => (current === entry.warehouse.id ? null : current))}
              onClick={() => onSelect(entry.warehouse.id)}
            >
              <span className={`bubble${selected ? " selected" : hoveredThis ? " hover" : ""}`} style={{ width: diameter, height: diameter }} />
            </button>
            <div
              className={`bubble-label${hoveredThis || selected ? " strong" : ""}${dimmed ? " dim" : ""}`}
              style={{ left: x, top: y + diameter / 2 + 4, zIndex: 2 }}
            >
              {entry.warehouse.name}
            </div>
          </div>
        );
      })}
      {hovered && size.width > 0 ? (
        <Tooltip
          entry={hovered}
          projection={projection}
          zoom={zoom}
          width={size.width}
          height={size.height}
          uMax={uMax}
          tipHeight={tipHeight}
          onHeight={setTipHeight}
        />
      ) : null}
      {uMax > 0 ? <Legend uMax={uMax} values={legend} /> : null}
      <UnmappedList
        entries={ordered.filter((entry) => entry.warehouse.lat == null || entry.warehouse.lng == null)}
        selectedId={selectedId}
        onSelect={onSelect}
      />
      {empty ? (
        <div className="empty">
          <span>No inventory matches these filters</span>
          <button type="button" className="linkish" onClick={onClear}>
            Clear filters
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Legend({ uMax, values }: { uMax: number; values: number[] }) {
  return (
    <div className="legend">
      <div className="legend-title">Units per warehouse</div>
      <div className="legend-plot">
        {values.map((value) => {
          const diameter = 64 * Math.sqrt(value / uMax);
          const top = 64 - diameter;
          return (
            <div key={value}>
              <span className="legend-circle" style={{ width: diameter, height: diameter, left: 32 - diameter / 2, top }} />
              <span className="legend-leader" style={{ left: 32, top, width: 44 }} />
              <span className="legend-label num" style={{ left: 80, top }}>
                {formatUnits(value)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function cssZoom(transform: ZoomTransform) {
  return `translate(${transform.x}px, ${transform.y}px) scale(${transform.k})`;
}

function Tooltip({
  entry,
  projection,
  zoom,
  width,
  height,
  uMax,
  tipHeight,
  onHeight,
}: {
  entry: MapWarehouse;
  projection: ReturnType<typeof geoAlbersUsa>;
  zoom: ZoomTransform;
  width: number;
  height: number;
  uMax: number;
  tipHeight: number;
  onHeight: (height: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) {
      const next = ref.current.offsetHeight;
      if (next !== tipHeight) onHeight(next);
    }
  });

  const projected = projectWarehouse(projection, entry.warehouse);
  if (!projected) return null;
  const point = zoom.apply(projected);
  const diameter = bubbleDiameter(entry.units, uMax);
  const radius = diameter / 2;
  const anchorW = 8;
  const gap = 6;
  const tipW = 240;
  const [x, y] = point;
  const roomLeft = x - radius - gap - anchorW;
  const roomRight = width - (x + radius + gap + anchorW);
  const side = roomLeft >= tipW || roomLeft >= roomRight ? "left" : "right";
  const unclampedTop = y - tipHeight / 2;
  const top = Math.max(8, Math.min(unclampedTop, height - tipHeight - 8));
  const left = side === "left" ? x - radius - gap - anchorW - tipW : x + radius + gap + anchorW;
  const anchorLeft = side === "left" ? left + tipW : left - anchorW;
  const anchorTop = Math.max(top + 8, Math.min(y - 6, top + tipHeight - 20));

  return (
    <>
      <div ref={ref} className="tip" id="warehouse-tooltip" role="tooltip" style={{ left, top, width: tipW }}>
        <div className="tip-rule" />
        <div className="tip-body">
          <div>
            <div className="tip-name">{entry.warehouse.name}</div>
            <div className="tip-addr">{entry.warehouse.mapped === false ? "Not mapped" : formatAddress(entry.warehouse.address)}</div>
          </div>
          <div className="tip-div" />
          <div className="tip-row">
            <span className="k">Units (filtered)</span>
            <span className="v num">{formatUnits(entry.units)}</span>
          </div>
          <div className="tip-row">
            <span className="k">SKUs</span>
            <span className="v num">{formatUnits(entry.skuCount)}</span>
          </div>
          {entry.topTypes.length > 0 ? <div className="tip-sub">Top {Math.min(3, entry.topTypes.length)} product types</div> : null}
          {entry.topTypes.map((type, index) => (
            <div className="tip-row" key={type.id}>
              <span className="k">
                {index + 1} {type.label}
              </span>
              <span className="vm num">{formatUnits(type.units)}</span>
            </div>
          ))}
        </div>
      </div>
      <img
        className="tip-anchor"
        src={anchorUrl}
        alt=""
        style={{
          left: anchorLeft,
          top: anchorTop,
          transform: side === "right" ? "scaleX(-1)" : undefined,
        }}
      />
    </>
  );
}

function projectWarehouse(projection: ReturnType<typeof geoAlbersUsa>, warehouse: Warehouse) {
  if (warehouse.lat == null || warehouse.lng == null) return null;
  return projection([warehouse.lng, warehouse.lat]);
}

function UnmappedList({
  entries,
  selectedId,
  onSelect,
}: {
  entries: MapWarehouse[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  if (entries.length === 0) return null;
  return (
    <div className="unmapped">
      <h3>Not mapped</h3>
      <ul>
        {entries.map((entry) => (
          <li key={entry.warehouse.id}>
            <button
              type="button"
              className={selectedId === entry.warehouse.id ? "active" : undefined}
              onClick={() => onSelect(entry.warehouse.id)}
            >
              <span>{entry.warehouse.name}</span>
              <span className="num">{formatUnits(entry.units)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Base width in inches, as a fraction string such as "5 3/8".
 * Source: AREMA Manual 2012, Table 4-3-17, via the A&K catalog.
 * Lookup order: section label, then nominal size, otherwise null.
 */

const SECTION_BASE: Record<string, string> = {
  "90RA": "5 1/8",
  "90RB": "4 49/64",
  "9030": "4 49/64",
  "90SF": "5 3/16",
  "9021": "5 3/16",
  "90AS": "5 3/8",
  "9040": "5 3/8",
  "9035": "5 3/32",
  "100RE": "5 3/8",
  "100RA": "5 1/2",
  "100AS": "5 3/4",
  "10035": "5 9/64",
  "100PS": "5",
  "105DY": "5 1/2",
  "105DL": "5 3/8",
  "115DY": "5 1/2",
  "127DY": "6 1/4",
  "85CP": "5",
  "85PS": "4 5/8",
  "8520": "4 7/8",
};

const SIZE_BASE: Record<number, string> = {
  75: "4 13/16",
  80: "5",
  85: "5 3/16",
  90: "5 3/8",
  100: "5 3/8",
  105: "5 3/8",
  110: "5 1/2",
  112: "5 1/2",
  113: "5 1/2",
  115: "5 1/2",
  119: "5 1/2",
  127: "6 1/4",
  130: "6",
  131: "6",
  132: "6",
  133: "6",
  136: "6",
  140: "6",
  141: "6",
};

export function baseWidthOf(sectionLabel: string | null | undefined, section: number | null | undefined): string | null {
  const label = String(sectionLabel ?? "")
    .replace(/\s+/g, "")
    .toUpperCase();
  if (label && SECTION_BASE[label]) return SECTION_BASE[label];
  if (section == null || Number.isNaN(Number(section))) return null;
  return SIZE_BASE[Number(section)] ?? null;
}

export function baseLabel(inches: string | null | undefined) {
  if (inches == null || inches === "") return "—";
  return `${inches}"`;
}

/** Whole inches plus an optional fraction, for sorting. */
export function baseInches(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = String(value)
    .trim()
    .match(/^(\d+)(?:\s+(\d+)\s*\/\s*(\d+))?$/);
  if (!match) return null;
  const whole = Number(match[1]);
  if (!match[2] || !match[3]) return whole;
  const denominator = Number(match[3]);
  if (!denominator) return null;
  return whole + Number(match[2]) / denominator;
}

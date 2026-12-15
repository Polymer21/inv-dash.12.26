import type { Feed } from "./schema";

export type FilterState = {
  railBase: string[] | null;
  condition: string[] | null;
  productType: string[] | null;
  region: string[] | null;
  length: string[] | null;
  added: string[];
};

export const ADDABLE = [
  { id: "region", label: "Region", param: "region" },
  { id: "length", label: "Length", param: "length" },
] as const;

const ADDABLE_IDS: string[] = ADDABLE.map((entry) => entry.id);

function idsOf(feed: Feed, key: "railBase" | "condition" | "productType" | "region" | "length") {
  return (feed.dimensions[key] ?? []).map((entry) => entry.id);
}

function parseList(params: URLSearchParams, key: string, allowed: string[]) {
  if (!params.has(key)) return null;
  return params
    .get(key)!
    .split(",")
    .map((part) => part.trim())
    .filter((id) => allowed.includes(id));
}

export function filtersFromParams(params: URLSearchParams, feed: Feed): FilterState {
  const added: string[] = [];
  const seen = new Set<string>();
  const push = (id: string) => {
    if (ADDABLE_IDS.includes(id) && !seen.has(id)) {
      seen.add(id);
      added.push(id);
    }
  };
  for (const id of (params.get("added") ?? "").split(",")) push(id.trim());
  if (params.has("region")) push("region");
  if (params.has("length")) push("length");

  return {
    railBase: parseList(params, "base", idsOf(feed, "railBase")),
    condition: parseList(params, "cond", idsOf(feed, "condition")),
    productType: parseList(params, "type", idsOf(feed, "productType")),
    region: added.includes("region") ? parseList(params, "region", idsOf(feed, "region")) : null,
    length: added.includes("length") ? parseList(params, "length", idsOf(feed, "length")) : null,
    added,
  };
}

export function filtersToParams(current: URLSearchParams, filters: FilterState) {
  const next = new URLSearchParams(current);
  const set = (key: string, value: string[] | null) => {
    if (value == null) next.delete(key);
    else next.set(key, value.join(","));
  };
  set("base", filters.railBase);
  set("cond", filters.condition);
  set("type", filters.productType);
  set("region", filters.added.includes("region") ? filters.region : null);
  set("length", filters.added.includes("length") ? filters.length : null);
  if (filters.added.length) next.set("added", filters.added.join(","));
  else next.delete("added");
  return next;
}

export function toMetricFilters(filters: FilterState) {
  return {
    railBase: filters.railBase,
    condition: filters.condition,
    productType: filters.productType,
    region: filters.region,
    length: filters.length,
  };
}

/** Pinned slicers: null means every value. Empty array matches nothing. */
export function togglePinned(current: string[] | null, id: string, allIds: string[], keepOne = false) {
  const selected = new Set(current ?? allIds);
  if (selected.has(id)) {
    if (keepOne && selected.size === 1) return current;
    selected.delete(id);
  } else {
    selected.add(id);
  }
  if (selected.size === allIds.length) return null;
  return allIds.filter((item) => selected.has(item));
}

/** Added slicers: null means nothing checked and no constraint. */
export function toggleAdded(current: string[] | null, id: string, allIds: string[]) {
  const selected = new Set(current ?? []);
  if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  if (selected.size === 0) return null;
  return allIds.filter((item) => selected.has(item));
}

export function isChecked(mode: "pinned" | "added", selection: string[] | null, id: string) {
  if (mode === "added") return selection != null && selection.includes(id);
  if (selection == null) return true;
  return selection.includes(id);
}

export function selectionList(mode: "pinned" | "added", selection: string[] | null, allIds: string[]) {
  if (mode === "added") return selection ?? [];
  return selection ?? allIds;
}

import type { Feed } from "./schema";
import { familyRank } from "./parseItem";
import { baseInches } from "./railBaseWidth";

export const NONE = "__none__";

export type DimensionKey =
  | "family"
  | "condition"
  | "section"
  | "grade"
  | "productType"
  | "finish"
  | "length"
  | "base"
  | "region";

export type FilterState = {
  family: string[] | null;
  condition: string[] | null;
  section: string[] | null;
  grade: string[] | null;
  productType: string[] | null;
  finish: string[] | null;
  length: string[] | null;
  base: string[] | null;
  region: string[] | null;
  added: string[];
};

export const ADDABLE: Array<{ id: DimensionKey; label: string; param: string }> = [
  { id: "grade", label: "Grade", param: "grade" },
  { id: "productType", label: "Product type", param: "type" },
  { id: "finish", label: "Finish", param: "finish" },
  { id: "length", label: "Length", param: "length" },
  { id: "base", label: "Base", param: "width" },
  { id: "region", label: "Region", param: "region" },
];

const ADDABLE_IDS: string[] = ADDABLE.map((entry) => entry.id);

const RAIL_FAMILIES = ["Rail", "Transition Rail"];

export function railDimensionsEnabled(family: string[] | null) {
  if (family == null) return true;
  return family.some((id) => RAIL_FAMILIES.includes(id));
}

function idsOf(feed: Feed, key: DimensionKey) {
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
  for (const entry of ADDABLE) {
    if (params.has(entry.param)) push(entry.id);
  }

  return {
    family: parseList(params, "family", idsOf(feed, "family")),
    condition: parseList(params, "cond", idsOf(feed, "condition")),
    section: parseList(params, "section", idsOf(feed, "section")),
    grade: added.includes("grade") ? parseList(params, "grade", idsOf(feed, "grade")) : null,
    productType: added.includes("productType") ? parseList(params, "type", idsOf(feed, "productType")) : null,
    finish: added.includes("finish") ? parseList(params, "finish", idsOf(feed, "finish")) : null,
    length: added.includes("length") ? parseList(params, "length", idsOf(feed, "length")) : null,
    base: added.includes("base") ? parseList(params, "width", idsOf(feed, "base")) : null,
    region: added.includes("region") ? parseList(params, "region", idsOf(feed, "region")) : null,
    added,
  };
}

export function filtersToParams(current: URLSearchParams, filters: FilterState) {
  const next = new URLSearchParams(current);
  const set = (key: string, value: string[] | null) => {
    if (value == null) next.delete(key);
    else next.set(key, value.join(","));
  };
  set("family", filters.family);
  set("cond", filters.condition);
  set("section", filters.section);
  set("grade", filters.added.includes("grade") ? filters.grade : null);
  set("type", filters.added.includes("productType") ? filters.productType : null);
  set("finish", filters.added.includes("finish") ? filters.finish : null);
  set("length", filters.added.includes("length") ? filters.length : null);
  set("width", filters.added.includes("base") ? filters.base : null);
  set("region", filters.added.includes("region") ? filters.region : null);
  next.delete("base");
  if (filters.added.length) next.set("added", filters.added.join(","));
  else next.delete("added");
  return next;
}

export function toMetricFilters(filters: FilterState) {
  const rail = railDimensionsEnabled(filters.family);
  return {
    family: filters.family,
    condition: filters.condition,
    section: rail ? filters.section : null,
    grade: filters.added.includes("grade") ? filters.grade : null,
    productType: filters.added.includes("productType") ? filters.productType : null,
    finish: filters.added.includes("finish") ? filters.finish : null,
    length: filters.added.includes("length") ? filters.length : null,
    base: rail && filters.added.includes("base") ? filters.base : null,
    region: filters.added.includes("region") ? filters.region : null,
  };
}

export function sortOptions<T extends { id: string; label: string }>(dimension: DimensionKey, options: T[]) {
  const rest = options.filter((option) => option.id !== NONE);
  const none = options.filter((option) => option.id === NONE);
  rest.sort((a, b) => compareOption(dimension, a, b));
  return [...rest, ...none];
}

function compareOption(dimension: DimensionKey, a: { id: string; label: string }, b: { id: string; label: string }) {
  if (dimension === "family") return familyRank(a.id) - familyRank(b.id) || a.label.localeCompare(b.label);
  if (dimension === "section" || dimension === "length") return numeric(a.id) - numeric(b.id) || a.label.localeCompare(b.label);
  if (dimension === "base") return (baseInches(a.id) ?? 999) - (baseInches(b.id) ?? 999) || a.label.localeCompare(b.label);
  if (dimension === "condition") return order(a.id, ["New", "Relay"]) - order(b.id, ["New", "Relay"]);
  if (dimension === "grade") return order(a.id, ["R1", "R2", "R3"]) - order(b.id, ["R1", "R2", "R3"]);
  if (dimension === "finish") return order(a.id, ["Blank", "Drilled", "Mix"]) - order(b.id, ["Blank", "Drilled", "Mix"]);
  return a.label.localeCompare(b.label);
}

function numeric(value: string) {
  const match = value.match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : Number.POSITIVE_INFINITY;
}

function order(value: string, list: string[]) {
  const index = list.indexOf(value);
  return index === -1 ? list.length : index;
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

// Deterministic parser for inventory item name/description -> slicer dimensions.
// parseItem(name, description) -> { family, section, sectionLabel, base, condition, grade, productType, finish, length }
// `section` is the nominal size (115, 136). `sectionLabel` is the raw code (90RA, 9040).
// `base` is the base width from the AREMA lookup.

import { baseWidthOf } from "./railBaseWidth.ts";

const norm = (s: string | null | undefined) => String(s ?? "").replace(/\s+/g, " ").trim();

const SECTION_SUFFIX = "RE|RA|RB|DY|HF|SF|AS|PS|DL|CP";

// Ordered: first match wins. Tested on the name, then (for coded names) on the description.
export const FAMILY_RULES: [string, RegExp][] = [
  ["Scrap & Mixed OTM", /^(rail (otm )?scrap|scrap\/otm|mixed otm)/i],
  ["Rail", /^rail\s?\d/i],
  ["Rail", /^rail mix\b/i],
  ["Transition Rail", /^transition\s?\d/i],
  ["Stock Rails", /^(stockrail|stock rails?)/i],
  ["Guard Rail", /^guard rail/i],
  ["Insulated Joints", /^ij\s?\d/i],
  ["Insulated Joint Bars", /^(ijbar|zulu 1\d\b|joint bar insulated)/i],
  ["Joint Bars", /^(jbn?\s?\d|jb\b|jbn?\d)/i],
  ["Compromise Bars", /^cb\s?\d|^cb\b/i],
  ["Frogs", /^frog/i],
  ["Switch Points", /^(swp\s?\d|switchpoint|switch points?)\b/i],
  ["Switch Stands", /^(swstand|high rise)/i],
  ["Switch Parts", /^(rod\s?#|connectingrod|connecting rod|gauge|pointclips|hb\s?\d|braces|switch (plate|rod))/i],
  ["Turnouts", /^zulu 50\b|turnout #/i],
  ["Derails", /^derail/i],
  ["Wheel Stops & Bumping Posts", /^(wheel (stop|chock)|bumping post)/i],
  ["Crossings", /^(crossing\s?\d|crossing timbers|diamond crossing)/i],
  ["Tie Plates", /^(tpds|tpss|tppandrol|tp\s?\d|lbftp|victor cast|pandrol guard|hook\s+[a-z]{1,2}\d)/i],
  ["Ties", /^(tie\b(?! (plug|tongs))|steel ties)/i],
  ["Spikes & Screws", /^(trackspikes|screwspike|lagscrew|tie plug)/i],
  ["Anchors", /^anchor/i],
  ["Clips, Pads & Insulators", /^(clip|pad\b|pad\d|pad:|pandrol \d|forged weld|insulator|irc-|tp bushing|heco)/i],
  ["Bolts", /^(b\d|b\s?\d|bolts? |huck|all thread)/i],
  ["Nuts & Washers", /^(nut |lw|cotter)/i],
  ["Welding & Repair", /^(weld |dbar)/i],
  ["Signs", /sign/i],
  ["Tools & Supplies", /^(rail (bender|bolt|dogs|grease|jack|puller|skate)|claw bar|maul|wrench|tool|tie tongs|switch lube|xing slings|rerailer)/i],
];

const DESC_RULES: [string, RegExp][] = [
  ["Switch Points", /^(new|relay)\s*-?\s*switch points?/i],
  ["Stock Rails", /^(new|relay)\s*-?\s*stock rails?/i],
];

export type ParsedItem = {
  family: string;
  section: number | null;
  sectionLabel: string | null;
  base: string | null;
  condition: "New" | "Relay" | null;
  grade: "R1" | "R2" | "R3" | null;
  productType: string | null;
  finish: "Blank" | "Drilled" | "Mix" | null;
  length: string | null;
};

export function familyOf(name: string, description = "") {
  const n = norm(name);
  const d = norm(description);
  for (const [fam, re] of FAMILY_RULES) if (re.test(n)) return fam;
  for (const [fam, re] of DESC_RULES) if (re.test(d)) return fam;
  return "Other";
}

export function conditionOf(name: string, description = ""): "New" | "Relay" | null {
  const d = norm(description);
  const n = norm(name);
  // Name wins: a standalone N token, or a size glued to N, is New.
  // A standalone R / R1 / R2 / R3 token is Relay. Description is only the fallback.
  if (/(^|\s)N(\s|$)/.test(n) || /\d+N$/.test(n)) return "New";
  if (/(^|\s)R[123]?(\s|$)/.test(n) || /(^|\s)relay(\s|$)/i.test(n)) return "Relay";
  const m = d.match(/^(new|relay)\b/i);
  if (m) return m[1].toLowerCase() === "new" ? "New" : "Relay";
  return null;
}

const gradeOf = (n: string, d: string): "R1" | "R2" | "R3" | null => {
  const m = n.match(/(?:^|\s)R([123])(?:\s|$)/) || d.match(/^relay\s+([123])\b/i);
  return m ? (`R${m[1]}` as "R1" | "R2" | "R3") : null;
};

function sectionNumber(digits: string) {
  if (digits.length >= 4) return Number(digits.startsWith("1") ? digits.slice(0, 3) : digits.slice(0, 2));
  return Number(digits);
}

function parseRail(n: string, d: string) {
  const sm = n.match(new RegExp(`^rail\\s?(\\d{2,5})(?:\\s?(${SECTION_SUFFIX})\\b)?`, "i"));
  let section: number | null = null;
  let sectionLabel: string | null = null;
  if (sm) {
    const digits = sm[1];
    const suffix = sm[2] ? sm[2].replace(/\s+/g, "").toUpperCase() : "";
    sectionLabel = suffix ? `${digits}${suffix}` : digits;
    section = sectionNumber(digits);
  }
  const base = baseWidthOf(sectionLabel, section);
  const both = `${n} | ${d}`;
  let productType = "Standard";
  if (/\d\s?-\s?\d{3}\s+COMP\b/i.test(n) || /\bcomp\b/i.test(n)) productType = "Compromise";
  else if (/\bTO\b/.test(n) || /from turnouts/i.test(d)) productType = "Turnout";
  else if (/\bshorts\b/i.test(n)) productType = "Shorts";
  else if (/intermediate strength/i.test(n) || /\bRE IS\b/.test(d)) productType = "Intermediate Strength";
  else if (/head hardened/i.test(n) || /\bHH\b/.test(d)) productType = "Head Hardened";
  else if (/\bIQ-F\b/i.test(both)) productType = "IQ-F";
  else if (/\bIQ\b/i.test(both)) productType = "IQ";
  else if (/\bNTBP\b/i.test(both)) productType = "NTBP";

  let finish: "Blank" | "Drilled" | "Mix" | null = null;
  if (/\bmix\b/i.test(n) || /mix drilled\/blank|drilled\/blank/i.test(d)) finish = "Mix";
  else if (/drilled/i.test(n)) finish = "Drilled";
  else if (/blank/i.test(n)) finish = "Blank";
  else if (/drilled/i.test(d)) finish = "Drilled";
  else if (/blank/i.test(d)) finish = "Blank";

  let length: string | null = null;
  const ln = n.match(/(?:^|[\s-])(40|60|80)(?:\s|$)/);
  const ld = d.match(/(\d{2})\s?'(?!\s?-)/);
  const lr = d.match(/(\d{2})\s?'?\s?-\s?(\d{2})\s?('|foot|ft)/i);
  if (ln) length = ln[1];
  else if (ld && !lr) length = ld[1];
  else if (lr) length = `${lr[1]}-${lr[2]}`;
  return { section, sectionLabel, base, productType, finish, length };
}

function subtypeOf(family: string, n: string, d: string) {
  const t = (pairs: [string, RegExp][]) => {
    for (const [v, re] of pairs) if (re.test(n) || re.test(d)) return v;
    return null;
  };
  switch (family) {
    case "Bolts":
      return t([
        ["Huck", /huck/i],
        ["All Thread", /all thread/i],
        ["Hook", /hook bolt/i],
        ["Button Head", /button/i],
        ["Thin Head", /\bTH\b|thin head/i],
        ["Hex", /\bhex\b/i],
        ["Square Head", /\bSQ\b|\bSH\b|square head/i],
      ]);
    case "Ties":
      return t([
        ["Composite", /comp(osite)?\b/i],
        ["Landscape", /^tie L\d|landscape/i],
        ["Preplated", /preplated|pre-plated/i],
        ["Concrete", /concrete/i],
        ["Steel", /steel/i],
        ["Wood", /./],
      ]);
    case "Switch Points":
      return t([
        ["Samson", /\bSAM(SON)?\b/i],
        ["Knife", /knife/i],
        ["Standard", /\bSTD\b/i],
        ["Guard", /guard/i],
      ]);
    case "Tie Plates":
      return t([
        ["Double Shoulder", /^TPDS|\bDS\b/i],
        ["Single Shoulder", /^TPSS|\bSS\b/i],
        ["Hook Twin", /hook twin/i],
        ["Pandrol / Elastic", /pandrol|victor|lbf|eclip/i],
      ]);
    case "Frogs":
      return t([
        ["SMSG", /smsg/i],
        ["RBM", /\bRBM\b/i],
        ["Spring", /spring/i],
        ["Bolted", /bolted/i],
      ]);
    case "Spikes & Screws":
      return t([
        ["Track Spike", /trackspike|track spike/i],
        ["Screw Spike", /screwspike|screw spike/i],
        ["Lag Screw", /lag ?screw/i],
        ["Tie Plug", /tie plug/i],
      ]);
    default:
      return null;
  }
}

export function parseItem(name: string, description = ""): ParsedItem {
  const n = norm(name);
  const d = norm(description);
  const family = familyOf(n, d);
  const condition = conditionOf(n, d);
  const grade = gradeOf(n, d);
  if (family === "Rail") return { family, ...parseRail(n, d), condition, grade };
  if (family === "Transition Rail") {
    const m = n.match(/(\d{2,3})\s?-\s?(\d{2,3})/);
    const section = m ? Number(m[1]) : null;
    const sectionLabel = m ? `${m[1]}-${m[2]}` : null;
    return {
      family,
      section,
      sectionLabel,
      base: baseWidthOf(sectionLabel, section),
      condition,
      grade,
      productType: "Transition",
      finish: null,
      length: (d.match(/\b(\d{2})\s+PER\b/) || [])[1] ?? null,
    };
  }
  return {
    family,
    section: null,
    sectionLabel: null,
    base: null,
    condition,
    grade,
    productType: subtypeOf(family, n, d),
    finish: null,
    length: null,
  };
}

export function isClean(p: ParsedItem) {
  if (p.family === "Other") return false;
  if (p.family === "Rail") return !!p.condition && p.section != null && !!p.productType && (p.finish != null || p.length != null);
  return true;
}

export function familyRank(name: string) {
  const index = FAMILY_RULES.findIndex(([family]) => family === name);
  if (name === "Other") return FAMILY_RULES.length + 1;
  return index === -1 ? FAMILY_RULES.length : index;
}

export default parseItem;

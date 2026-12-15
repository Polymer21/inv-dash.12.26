/**
 * Parse rail size, condition, product type, and length from an item name
 * and description. Names follow patterns such as "Rail115 Standard 40 N"
 * and "Rail 132 R1". Descriptions may start with "New - " or "Relay - ".
 *
 * @param {{ name?: string, description?: string }} item
 */
export function parseRailItem(item) {
  const name = String(item?.name ?? "").trim();
  const description = String(item?.description ?? "").trim();

  const baseMatch = name.match(/rail\s*(\d+)/i);
  const railBase = baseMatch ? baseMatch[1] : null;

  let condition = null;
  let relayGrade = null;
  if (/^new\s*-/i.test(description)) {
    condition = "new";
  } else if (/^relay\s*-/i.test(description)) {
    condition = "relay";
  } else {
    const grade = name.match(/\bR([123])\b/);
    if (grade) {
      condition = "relay";
      relayGrade = `R${grade[1]}`;
    } else if (/\sN$/.test(name)) {
      condition = "new";
    }
  }

  if (condition === "relay" && !relayGrade) {
    const grade = name.match(/\bR([123])\b/);
    if (grade) relayGrade = `R${grade[1]}`;
  }

  const productTypes = [
    ["IQ-F Blank", "iq-f-blank"],
    ["Head Hardened", "head-hardened"],
    ["IQ Blank", "iq-blank"],
    ["Standard", "standard"],
    ["Drilled", "drilled"],
    ["NTBP", "ntbp"],
    ["COMP", "comp"],
    ["MIX", "mix"],
  ];
  let productType = "other";
  let productTypeLabel = "Other";
  const haystack = name.toLowerCase();
  for (const [label, id] of productTypes) {
    if (haystack.includes(label.toLowerCase())) {
      productType = id;
      productTypeLabel = label;
      break;
    }
  }

  const lengthMatch = name.match(/\b(40|60|80)\b/);
  const length = lengthMatch ? lengthMatch[1] : null;

  return { railBase, condition, relayGrade, productType, productTypeLabel, length };
}

export const PRODUCT_TYPE_ORDER = [
  "standard",
  "iq-blank",
  "iq-f-blank",
  "head-hardened",
  "drilled",
  "mix",
  "ntbp",
  "comp",
  "other",
];

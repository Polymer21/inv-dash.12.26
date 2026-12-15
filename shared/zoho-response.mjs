/** Zoho MCP tools wrap the API body as { headers, status, data }. */
export function zohoData(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload ?? {};
  const inner = payload.data;
  if (inner && typeof inner === "object" && !Array.isArray(inner)) {
    if (
      "items" in inner ||
      "item" in inner ||
      "page_context" in inner ||
      "pageContext" in inner ||
      "headers" in payload ||
      "status" in payload
    ) {
      return inner;
    }
  }
  return payload;
}

export function pageContext(payload) {
  const body = zohoData(payload);
  return body.page_context ?? body.pageContext ?? payload?.page_context ?? payload?.pageContext ?? {};
}

export function pageHasMore(payload) {
  const context = pageContext(payload);
  return Boolean(context.has_more_page ?? context.hasMorePage);
}

export function extractLocations(payload) {
  const body = zohoData(payload);
  const list = body.locations ?? payload?.locations ?? [];
  return Array.isArray(list) ? list : [];
}

export function extractItems(payload) {
  const body = zohoData(payload);
  if (Array.isArray(body)) return body;
  if (Array.isArray(body.items)) return body.items;
  if (Array.isArray(payload?.items)) return payload.items;
  return [];
}

export function extractItem(payload) {
  const body = zohoData(payload);
  return body.item ?? payload?.item ?? body;
}

/** Strip a trailing " (Warehouse)" and compare case-insensitively. */
export function normalizeLocationName(value) {
  return String(value ?? "")
    .trim()
    .replace(/\s*\(warehouse\)\s*$/i, "")
    .trim()
    .toLowerCase();
}

export function formatSyncSummary({ pages, seen, kept, ignored, unitsByWarehouse }) {
  const units = Object.entries(unitsByWarehouse)
    .map(([id, count]) => `${id}=${count}`)
    .join(" ");
  return `Sync summary: pages=${pages} items_seen=${seen} items_kept=${kept} ignored=${ignored} units ${units}`.trim();
}

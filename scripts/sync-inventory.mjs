import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { buildFeed } from "../shared/build-feed.mjs";
import { extractItem, extractItems, formatSyncSummary, pageHasMore } from "../shared/zoho-response.mjs";
import { LoginRequiredError, ZohoAuthProvider, explainAuthError, markFeedAuthError, savedAccess } from "./zoho-oauth.mjs";

const CONCURRENCY = 4;
const RETRIES = 3;

export function syncStartupMessage({ mcpUrl, orgId, signedIn }) {
  const url = (mcpUrl || "").trim();
  const org = (orgId || "").trim();
  if (!url || url.includes("example.invalid")) {
    return "ZOHO_INVENTORY_MCP_URL not set, copy .env.example to .env";
  }
  if (!org || org === "your-organization-id") {
    return "ZOHO_ORG_ID not set, copy .env.example to .env";
  }
  if (!signedIn) return "not signed in, run npm run zoho:login";
  return null;
}

export function loadWarehouseConfig(localPath = path.resolve(process.env.WAREHOUSES_CONFIG || "config/warehouses.local.json"), examplePath = path.resolve("config/warehouses.example.json"), warn = console.warn) {
  const example = fs.existsSync(examplePath) ? JSON.parse(fs.readFileSync(examplePath, "utf8")) : {};
  const ignoreLocations = mergeIgnore(example.ignoreLocations);
  if (!fs.existsSync(localPath)) {
    warn(
      "config/warehouses.local.json is missing. Every stocked location is included under its Zoho name with no map coordinates. Copy config/warehouses.example.json to config/warehouses.local.json to place yards.",
    );
    return { unmapped: true, warehouses: [], ignoreLocations };
  }
  const config = JSON.parse(fs.readFileSync(localPath, "utf8"));
  if (!Array.isArray(config.warehouses) || config.warehouses.length === 0) {
    throw new Error("Warehouse config is empty");
  }
  return {
    unmapped: false,
    warehouses: config.warehouses,
    ignoreLocations: mergeIgnore(config.ignoreLocations ?? example.ignoreLocations),
  };
}

function mergeIgnore(extra) {
  const names = ["Dropship", ...(Array.isArray(extra) ? extra : [])];
  return [...new Set(names.map((name) => String(name).trim()).filter(Boolean))];
}

export function readIgnoreNames(file = path.resolve("config/ignore-items.local.json")) {
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  return Array.isArray(parsed.names) ? parsed.names.map((name) => String(name).trim()).filter(Boolean) : [];
}

export async function syncInventory({ mcpUrl: url, orgId: organizationId }) {
  const config = loadWarehouseConfig();
  const client = new Client({ name: "inventory-sync", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    authProvider: new ZohoAuthProvider({ interactive: false }),
  });
  try {
    await client.connect(transport);
    const catalog = await client.listTools();
    const tools = catalog.tools ?? [];
    const listTool = pickTool(tools, [/list[-_\s]?items$/i]);
    const getTool = pickTool(tools, [/get[-_\s]?item$/i]);
    if (!listTool || !getTool) throw new Error("Inventory tools were not found on the MCP server");

    const listed = await listActiveItems(client, listTool, organizationId);
    const details = await mapPool(listed.items, CONCURRENCY, (summary) =>
      withRetry(() => readItem(client, getTool, organizationId, summary)),
    );
    const pulledAt = new Date().toISOString();
    const feed = buildFeed({
      warehouses: config.warehouses,
      unmapped: config.unmapped,
      ignoreLocations: config.ignoreLocations,
      ignoreNames: readIgnoreNames(),
      items: details,
      pulledAt,
      organizationId,
      system: "zoho-inventory",
    });
    if (feed.schemaVersion !== 1 || !Array.isArray(feed.stock) || !Array.isArray(feed.skus)) {
      throw new Error("Built feed is invalid");
    }
    writeAtomic(feedPath(), feed);
    const unitsByWarehouse = {};
    for (const warehouse of feed.warehouses) unitsByWarehouse[warehouse.id] = 0;
    for (const row of feed.stock) {
      unitsByWarehouse[row.warehouseId] = (unitsByWarehouse[row.warehouseId] ?? 0) + row.unitsOnHand;
    }
    console.log(
      formatSyncSummary({
        pages: listed.pages,
        seen: listed.seen,
        kept: feed.skus.length,
        ignored: feed.diagnostics?.skippedIgnored ?? 0,
        unitsByWarehouse,
      }),
    );
    return { skus: feed.skus.length, stock: feed.stock.length };
  } finally {
    await client.close().catch(() => undefined);
  }
}

function pickTool(tools, patterns) {
  for (const pattern of patterns) {
    const match = tools.find((tool) => pattern.test(tool.name) && !/group|variant|master|details/i.test(tool.name));
    if (match) return match;
  }
  return null;
}

async function listActiveItems(client, tool, organizationId) {
  const items = [];
  let page = 1;
  let pages = 0;
  for (;;) {
    const payload = unwrap(
      await withRetry(() =>
        client.callTool({
          name: tool.name,
          arguments: argsFor(tool, { organizationId, query: { page, per_page: 200, filter_by: "Status.Active" } }),
        }),
      ),
    );
    const batch = extractItems(payload);
    pages += 1;
    items.push(...batch);
    if (!pageHasMore(payload) || batch.length === 0 || page >= 100) break;
    page += 1;
  }
  return {
    pages,
    seen: items.length,
    items,
  };
}

async function readItem(client, tool, organizationId, summary) {
  const itemId = itemIdOf(summary);
  if (!itemId) throw new Error("An item is missing an id");
  const payload = unwrap(
    await client.callTool({
      name: tool.name,
      arguments: argsFor(tool, { organizationId, path: { item_id: itemId }, query: {} }),
    }),
  );
  const item = extractItem(payload);
  return {
    sku: itemSku(item) || itemSku(summary),
    zohoItemId: String(itemId),
    name: itemName(item) || itemName(summary),
    description: item.description ?? summary.description ?? "",
    locations: locationsOf(item, item.last_modified_time ?? item.lastModifiedTime ?? summary.last_modified_time),
  };
}

function argsFor(tool, { organizationId, query, path: pathVars }) {
  const props = tool.inputSchema?.properties ?? {};
  if (props.query_params || props.path_variables) {
    const args = {};
    if (props.query_params) args.query_params = { organization_id: organizationId, ...(query ?? {}) };
    if (props.path_variables && pathVars) args.path_variables = pathVars;
    return args;
  }
  return { organization_id: organizationId, ...(query ?? {}), ...(pathVars ?? {}) };
}

function unwrap(result) {
  if (result?.isError) {
    const text = (result.content ?? []).map((part) => part.text ?? "").join(" ").trim();
    throw new Error(text || "Tool call failed");
  }
  if (result?.structuredContent && typeof result.structuredContent === "object") return result.structuredContent;
  const text = (result?.content ?? [])
    .filter((part) => part.type === "text")
    .map((part) => part.text ?? "")
    .join("\n")
    .trim();
  if (!text) return result ?? {};
  try {
    return JSON.parse(text);
  } catch {
    return { text };
  }
}

function itemName(item) {
  return String(item?.name ?? item?.item_name ?? "");
}

function itemIdOf(item) {
  return String(item?.item_id ?? item?.itemId ?? item?.id ?? "");
}

function itemSku(item) {
  return String(item?.sku ?? item?.sku_code ?? "").trim();
}

function locationsOf(item, fallbackModified) {
  const list = item?.locations ?? item?.warehouses ?? [];
  return list.map((location) => ({
    name: location.location_name ?? location.warehouse_name ?? location.name ?? "",
    onHand: Number(location.location_stock_on_hand ?? location.warehouse_stock_on_hand ?? location.stock_on_hand ?? 0),
    lastModified: location.last_modified_time ?? fallbackModified ?? null,
  }));
}

async function mapPool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const current = cursor;
      cursor += 1;
      results[current] = await worker(items[current], current);
    }
  }
  const workers = Array.from({ length: Math.min(limit, Math.max(items.length, 1)) }, () => run());
  if (items.length === 0) return results;
  await Promise.all(workers);
  return results;
}

async function withRetry(fn) {
  let last;
  for (let attempt = 0; attempt < RETRIES; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (isLoginRequired(error)) throw error;
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
    }
  }
  throw last;
}

function feedPath() {
  return path.resolve(process.env.INVENTORY_FEED_PATH || "public/data/inventory.json");
}

function writeAtomic(file, feed) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(feed, null, 2)}\n`);
  fs.renameSync(temporary, file);
}

function loadEnvFile() {
  const file = path.resolve(".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function isLoginRequired(error) {
  if (!error) return false;
  if (error instanceof LoginRequiredError || error.name === "LoginRequiredError") return true;
  return isLoginRequired(error.cause);
}

function safeError(error) {
  let message = explainAuthError(error);
  const orgId = process.env.ZOHO_ORG_ID;
  if (orgId && orgId !== "your-organization-id") message = message.split(orgId).join("[redacted]");
  if (/fetch failed/i.test(message)) {
    return (
      syncStartupMessage({
        mcpUrl: process.env.ZOHO_INVENTORY_MCP_URL,
        orgId: process.env.ZOHO_ORG_ID,
        signedIn: Boolean(savedAccess()),
      }) || "Sync failed: the inventory server could not be reached"
    );
  }
  return message;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  loadEnvFile();
  const hint = syncStartupMessage({
    mcpUrl: process.env.ZOHO_INVENTORY_MCP_URL,
    orgId: process.env.ZOHO_ORG_ID,
    signedIn: Boolean(savedAccess()),
  });
  if (hint) {
    console.error(hint);
    process.exit(1);
  }
  try {
    const count = await syncInventory({
      mcpUrl: process.env.ZOHO_INVENTORY_MCP_URL.trim(),
      orgId: process.env.ZOHO_ORG_ID.trim(),
    });
    console.log(`Sync wrote ${count.skus} SKUs and ${count.stock} stock rows.`);
  } catch (error) {
    if (isLoginRequired(error)) {
      markFeedAuthError("Run npm run zoho:login");
      console.error("not signed in, run npm run zoho:login");
      process.exit(1);
    }
    const message = safeError(error);
    if (message === "not signed in, run npm run zoho:login") markFeedAuthError("Run npm run zoho:login");
    console.error(message.startsWith("Sync failed:") ? message : `Sync failed: ${message}`);
    process.exit(1);
  }
}

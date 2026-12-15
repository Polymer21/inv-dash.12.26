import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { buildFeed } from "../shared/build-feed.mjs";
import {
  BudgetExceededError,
  DAILY_LIMIT_EXIT,
  DAILY_LIMIT_MESSAGE,
  DEFAULT_DAILY_BUDGET,
  DEFAULT_RATE_PER_MIN,
  RATE_LIMIT_EXIT,
  RATE_LIMIT_MESSAGE,
  RateLimitError,
} from "../shared/sync-pace.mjs";
import {
  BUDGET_PATH,
  ITEM_CACHE_PATH,
  LOCATION_CACHE_PATH,
  readBudget,
  readItemCache,
  runSync,
  writeJson,
} from "../shared/sync-run.mjs";
import { formatSyncSummary } from "../shared/zoho-response.mjs";
import { LoginRequiredError, ZohoAuthProvider, explainAuthError, markFeedAuthError, savedAccess } from "./zoho-oauth.mjs";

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

export function loadWarehouseConfig(localPath = path.resolve(process.env.WAREHOUSES_CONFIG || "config/warehouses.local.json"), warn = console.warn) {
  if (!fs.existsSync(localPath)) {
    warn(
      "config/warehouses.local.json is missing. Every stocked location is included under its Zoho name with no map coordinates. Copy config/warehouses.example.json to config/warehouses.local.json to place yards.",
    );
    return { unmapped: true, warehouses: [], ignoreLocations: [] };
  }
  const config = JSON.parse(fs.readFileSync(localPath, "utf8"));
  if (!Array.isArray(config.warehouses) || config.warehouses.length === 0) {
    throw new Error("Warehouse config is empty");
  }
  return {
    unmapped: false,
    warehouses: config.warehouses,
    ignoreLocations: cleanNames(config.ignoreLocations),
  };
}

function cleanNames(extra) {
  if (!Array.isArray(extra)) return [];
  return [...new Set(extra.map((name) => String(name).trim()).filter(Boolean))];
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
    const locationTool = pickTool(tools, [/list[-_\s]?locations$/i]);
    const bulkTool = tools.find((tool) => /itemdetails|list[-_\s]?item[-_\s]?details/i.test(tool.name));
    if (!listTool || !locationTool) throw new Error("Inventory tools were not found on the MCP server");

    const perMinute = Number(process.env.ZOHO_RATE_LIMIT_PER_MIN) || DEFAULT_RATE_PER_MIN;
    const cacheFile = path.resolve(process.env.ZOHO_ITEM_CACHE || ITEM_CACHE_PATH);
    const budgetFile = path.resolve(process.env.ZOHO_BUDGET_PATH || BUDGET_PATH);
    const locationFile = path.resolve(process.env.ZOHO_LOCATION_CACHE || LOCATION_CACHE_PATH);
    const budgetLimit = Number(process.env.ZOHO_DAILY_BUDGET) || DEFAULT_DAILY_BUDGET;
    const budget = readBudget(budgetFile, Date.now(), budgetLimit);
    const previous = readItemCache(cacheFile);
    const collected = await runSync({
      warehouses: config.warehouses,
      unmapped: config.unmapped,
      ignoreNames: readIgnoreNames(),
      ignoreLocations: config.ignoreLocations,
      checkpoint: previous.complete === false ? previous : null,
      perMinute,
      knownItemCount: previous.lastActiveCount || 1700,
      log: (line) => console.log(line),
      warn: (line) => console.warn(line),
      budget,
      onCharge: () => writeJson(budgetFile, { day: budget.day, calls: budget.calls }),
      onCheckpoint: (state) => writeJson(cacheFile, state),
      listLocations: () => callTool(client, locationTool, argsFor(locationTool, { organizationId, query: {} })),
      listItemsPage: ({ page, locationId }) =>
        callTool(
          client,
          listTool,
          argsFor(listTool, {
            organizationId,
            query: { page, per_page: 200, filter_by: "Status.Active", location_id: locationId },
          }),
        ),
      listItemDetails: bulkTool
        ? (ids) =>
            callTool(
              client,
              bulkTool,
              argsFor(bulkTool, { organizationId, query: { item_ids: ids.join(",") } }),
            )
        : null,
    });
    const pulledAt = new Date().toISOString();
    const feed = buildFeed({
      warehouses: config.warehouses,
      unmapped: config.unmapped,
      ignoreLocations: config.ignoreLocations,
      ignoreNames: readIgnoreNames(),
      items: collected.items,
      pulledAt,
      organizationId,
      system: "zoho-inventory",
    });
    if (feed.schemaVersion !== 1 || !Array.isArray(feed.stock) || !Array.isArray(feed.skus)) {
      throw new Error("Built feed is invalid");
    }
    writeAtomic(feedPath(), feed);
    writeJson(cacheFile, {
      complete: true,
      syncedAt: pulledAt,
      lastActiveCount: collected.lastActiveCount ?? collected.items.length,
      items: {},
    });
    if (collected.locations) writeJson(locationFile, { locations: collected.locations });
    const unitsByWarehouse = {};
    for (const warehouse of feed.warehouses) unitsByWarehouse[warehouse.id] = 0;
    for (const row of feed.stock) {
      unitsByWarehouse[row.warehouseId] = (unitsByWarehouse[row.warehouseId] ?? 0) + row.unitsOnHand;
    }
    console.log(
      formatSyncSummary({
        pages: collected.listCalls,
        seen: collected.lastActiveCount ?? collected.items.length,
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

async function callTool(client, tool, args) {
  return unwrap(
    await client.callTool({
      name: tool.name,
      arguments: args,
    }),
  );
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
    if (error instanceof BudgetExceededError) {
      console.error(error.message);
      process.exit(2);
    }
    if (error instanceof DailyLimitError || error?.code === 45) {
      markFeedAuthError(DAILY_LIMIT_MESSAGE);
      console.error(DAILY_LIMIT_MESSAGE);
      process.exit(DAILY_LIMIT_EXIT);
    }
    if (error instanceof RateLimitError || error?.code === 44) {
      markFeedAuthError(RATE_LIMIT_MESSAGE);
      console.error(RATE_LIMIT_MESSAGE);
      process.exit(RATE_LIMIT_EXIT);
    }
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

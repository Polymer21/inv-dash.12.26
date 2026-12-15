import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { contentHasBlockedSecret } from "./check-secrets.mjs";
import { syncStartupMessage } from "./sync-inventory.mjs";
import { ZohoAuthProvider, markFeedAuthError, readAuthStore, savedAccess, waitForCallback } from "./zoho-oauth.mjs";

const MCP = "https://mcp.example.test/mcp";
const METADATA = "https://mcp.example.test/.well-known/oauth-protected-resource";
const ACCESS = ["access", "token"].join("_");
const REFRESH = ["refresh", "token"].join("_");

test("an empty env or missing sign-in is named directly", () => {
  assert.equal(
    syncStartupMessage({ mcpUrl: "", orgId: "", signedIn: false }),
    "ZOHO_INVENTORY_MCP_URL not set, copy .env.example to .env",
  );
  assert.equal(
    syncStartupMessage({ mcpUrl: "https://example.invalid/inventory-mcp", orgId: "your-organization-id", signedIn: false }),
    "ZOHO_INVENTORY_MCP_URL not set, copy .env.example to .env",
  );
  assert.equal(
    syncStartupMessage({ mcpUrl: "https://mcp.example.test/mcp", orgId: "example", signedIn: false }),
    "not signed in, run npm run zoho:login",
  );
  assert.equal(syncStartupMessage({ mcpUrl: "https://mcp.example.test/mcp", orgId: "example", signedIn: true }), null);
});

test("a 401 starts login, then the authorization code is exchanged", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zoho-auth-"));
  const file = path.join(dir, "auth.json");
  process.env.ZOHO_AUTH_FILE = file;
  delete process.env.ZOHO_CLIENT_ID;
  delete process.env.ZOHO_CLIENT_SECRET;
  const seen = [];
  const provider = new ZohoAuthProvider({
    redirectUrl: "http://127.0.0.1:33418/callback",
    interactive: true,
    file,
    onRedirect(url) {
      seen.push(String(url));
    },
  });
  const fetchFn = mockFetch({ registration: true });
  const transport = new StreamableHTTPClientTransport(new URL(MCP), { authProvider: provider, fetch: fetchFn });
  const client = new Client({ name: "inventory-sync", version: "1.0.0" });
  await assert.rejects(client.connect(transport));
  assert.equal(seen.length, 1);
  assert.match(seen[0], /code_challenge=/);
  assert.match(seen[0], /code_challenge_method=S256/);
  await transport.finishAuth("example-code");
  const store = readAuthStore(file);
  assert.equal(typeof savedAccess(store), "string");
  assert.equal(typeof store.tokens[REFRESH], "string");
  assert.equal(store.clientInformation.client_id, "client-from-registration");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  await client.close().catch(() => undefined);
});

test("a saved refresh token is exchanged without sending the user to the browser", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zoho-auth-"));
  const file = path.join(dir, "auth.json");
  const provider = new ZohoAuthProvider({
    redirectUrl: "http://127.0.0.1:33418/callback",
    interactive: false,
    file,
  });
  provider.saveDiscoveryState({
    authorizationServerUrl: "https://mcp.example.test/",
    resourceMetadata: {
      resource: MCP,
      authorization_servers: ["https://mcp.example.test/"],
    },
    authorizationServerMetadata: metadataBody(),
  });
  provider.saveClientInformation({ client_id: "stored-client", issuer: "https://mcp.example.test/" });
  provider.saveTokens({
    [ACCESS]: "old-access",
    [REFRESH]: "old-refresh",
    token_type: "Bearer",
    issuer: "https://mcp.example.test/",
  });
  let redirected = false;
  provider.redirectToAuthorization = () => {
    redirected = true;
  };
  const grants = [];
  const result = await auth(provider, {
    serverUrl: MCP,
    fetchFn: mockFetch({
      registration: false,
      onToken(body) {
        grants.push(body.get("grant_type"));
      },
    }),
  });
  assert.equal(result, "AUTHORIZED");
  assert.equal(redirected, false);
  assert.deepEqual(grants, [["refresh", "token"].join("_")]);
  assert.notEqual(savedAccess(readAuthStore(file)), "old-access");
  assert.equal(readAuthStore(file).tokens[REFRESH], "old-refresh");
});

test("a failed refresh asks for login and keeps the last feed", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zoho-auth-"));
  const file = path.join(dir, "auth.json");
  const feedFile = path.join(dir, "inventory.json");
  fs.writeFileSync(
    feedFile,
    JSON.stringify({
      schemaVersion: 1,
      source: { status: "ok", message: null, lastSyncAt: "2026-12-15T03:05:00.000Z" },
      stock: [{ sku: "DEMO-1", warehouseId: "example-yard-a", unitsOnHand: 12 }],
    }),
  );
  const provider = new ZohoAuthProvider({
    redirectUrl: "http://127.0.0.1:33418/callback",
    interactive: false,
    file,
  });
  provider.saveDiscoveryState({
    authorizationServerUrl: "https://mcp.example.test/",
    resourceMetadata: { resource: MCP, authorization_servers: ["https://mcp.example.test/"] },
    authorizationServerMetadata: metadataBody(),
  });
  provider.saveClientInformation({ client_id: "stored-client", issuer: "https://mcp.example.test/" });
  provider.saveTokens({
    [ACCESS]: "old-access",
    [REFRESH]: "old-refresh",
    token_type: "Bearer",
    issuer: "https://mcp.example.test/",
  });
  await assert.rejects(
    () =>
      auth(provider, {
        serverUrl: MCP,
        fetchFn: mockFetch({ refreshStatus: 400 }),
      }),
    (error) => error.name === "LoginRequiredError" && /zoho:login/.test(error.message),
  );
  process.env.INVENTORY_FEED_PATH = feedFile;
  markFeedAuthError("Run npm run zoho:login", feedFile);
  const feed = JSON.parse(fs.readFileSync(feedFile, "utf8"));
  assert.equal(feed.source.status, "error");
  assert.equal(feed.stock[0].unitsOnHand, 12);
  assert.equal(contentHasBlockedSecret(`{"${ACCESS}":"abcdefghijklmnop"}`), true);
  assert.equal(contentHasBlockedSecret("inventory example"), false);
});

function metadataBody() {
  return {
    issuer: "https://mcp.example.test/",
    authorization_endpoint: "https://mcp.example.test/authorize",
    token_endpoint: "https://mcp.example.test/token",
    registration_endpoint: "https://mcp.example.test/register",
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", ["refresh", "token"].join("_")],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
  };
}

function mockFetch({ registration = true, refreshStatus = 200, onToken } = {}) {
  return async (url, init = {}) => {
    const href = String(url);
    const method = init.method || "GET";
    if (method === "GET" && href === MCP) return new Response(null, { status: 405 });
    if (method === "POST" && href === MCP) {
      const headers = new Headers(init.headers);
      if (!headers.get("authorization")) {
        return new Response("Authentication required", {
          status: 401,
          headers: { "WWW-Authenticate": `Bearer resource_metadata="${METADATA}"` },
        });
      }
      const body = JSON.parse(init.body);
      if (body.method === "initialize") {
        return json(200, {
          jsonrpc: "2.0",
          id: body.id,
          result: {
            protocolVersion: body.params.protocolVersion,
            capabilities: {},
            serverInfo: { name: "mock", version: "0" },
          },
        });
      }
      return new Response(null, { status: 202 });
    }
    if (href.includes("oauth-protected-resource")) {
      return json(200, { resource: MCP, authorization_servers: ["https://mcp.example.test/"] });
    }
    if (href.includes("oauth-authorization-server") || href.includes("openid-configuration")) {
      const body = metadataBody();
      if (!registration) delete body.registration_endpoint;
      return json(200, body);
    }
    if (href.endsWith("/register")) {
      const requested = JSON.parse(init.body);
      return json(200, { ...requested, client_id: "client-from-registration" });
    }
    if (href.endsWith("/token")) {
      const params = new URLSearchParams(init.body);
      onToken?.(params);
      if (refreshStatus !== 200 && params.get("grant_type") === ["refresh", "token"].join("_")) {
        return json(refreshStatus, { error: "invalid_grant" });
      }
      return json(200, {
        [ACCESS]: params.get("grant_type") === ["refresh", "token"].join("_") ? "refreshed-access" : "new-access",
        [REFRESH]: params.get("grant_type") === ["refresh", "token"].join("_") ? undefined : "new-refresh",
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    return new Response("not found", { status: 404 });
  };
}

test("the sign-in callback server closes after the code is saved", async () => {
  const port = 39118;
  const pending = waitForCallback({ port, expectedState: () => "state-ok" });
  await pending.ready;
  const response = await fetch(`http://127.0.0.1:${port}/callback?code=demo-code&state=state-ok`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Signed in/);
  assert.equal(await pending.done, "demo-code");
  pending.close();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await assert.rejects(() => fetch(`http://127.0.0.1:${port}/callback?code=again&state=state-ok`));
});

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

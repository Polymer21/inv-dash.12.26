import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export const DEFAULT_OAUTH_PORT = 33418;
const ACCESS = ["access", "token"].join("_");
const REFRESH = ["refresh", "token"].join("_");

export class LoginRequiredError extends Error {
  constructor() {
    super("Run npm run zoho:login");
    this.name = "LoginRequiredError";
  }
}

export function authFile() {
  return path.resolve(process.env.ZOHO_AUTH_FILE || ".zoho-auth.json");
}

export function callbackUrl(port = oauthPort()) {
  return `http://127.0.0.1:${port}/callback`;
}

export function oauthPort() {
  const raw = process.env.ZOHO_OAUTH_PORT;
  const port = Number(raw || DEFAULT_OAUTH_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("ZOHO_OAUTH_PORT must be a TCP port");
  }
  return port;
}

function emptyStore() {
  return { clientInformation: null, tokens: null, codeVerifier: null, discoveryState: null };
}

export function readAuthStore(file = authFile()) {
  if (!fs.existsSync(file)) return emptyStore();
  return { ...emptyStore(), ...JSON.parse(fs.readFileSync(file, "utf8")) };
}

export function writeAuthStore(store, file = authFile()) {
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporary, file);
  fs.chmodSync(file, 0o600);
}

export class ZohoAuthProvider {
  constructor({ redirectUrl, interactive = false, onRedirect, file } = {}) {
    this.redirectUrl = redirectUrl ?? callbackUrl();
    this.interactive = interactive;
    this.onRedirect = onRedirect;
    this.file = file ?? authFile();
    this.store = readAuthStore(this.file);
    this._state = null;
  }

  get clientMetadata() {
    const secret = process.env.ZOHO_CLIENT_SECRET;
    return {
      client_name: "Inventory sync",
      redirect_uris: [String(this.redirectUrl)],
      grant_types: ["authorization_code", ["refresh", "token"].join("_")],
      response_types: ["code"],
      token_endpoint_auth_method: secret ? "client_secret_post" : "none",
    };
  }

  clientInformation() {
    const clientId = process.env.ZOHO_CLIENT_ID;
    if (clientId) {
      const saved = this.store.clientInformation ?? {};
      return {
        client_id: clientId,
        ...(process.env.ZOHO_CLIENT_SECRET ? { client_secret: process.env.ZOHO_CLIENT_SECRET } : {}),
        ...(saved.issuer ? { issuer: saved.issuer } : {}),
      };
    }
    return this.store.clientInformation ?? undefined;
  }

  saveClientInformation(clientInformation) {
    this.store.clientInformation = clientInformation;
    this.persist();
  }

  tokens() {
    return this.store.tokens ?? undefined;
  }

  saveTokens(tokens) {
    this.store.tokens = tokens;
    this.persist();
  }

  redirectToAuthorization(authorizationUrl) {
    if (!this.interactive) throw new LoginRequiredError();
    this.onRedirect?.(authorizationUrl);
  }

  saveCodeVerifier(codeVerifier) {
    this.store.codeVerifier = codeVerifier;
    this.persist();
  }

  codeVerifier() {
    if (!this.store.codeVerifier) throw new Error("Missing PKCE code verifier. Run npm run zoho:login again.");
    return this.store.codeVerifier;
  }

  state() {
    if (!this._state) this._state = randomBytes(16).toString("hex");
    return this._state;
  }

  currentState() {
    return this._state;
  }

  saveDiscoveryState(state) {
    this.store.discoveryState = state;
    this.persist();
  }

  discoveryState() {
    return this.store.discoveryState ?? undefined;
  }

  invalidateCredentials(scope) {
    if (scope === "all" || scope === "tokens") this.store.tokens = null;
    if (scope === "all" || scope === "client") this.store.clientInformation = null;
    if (scope === "all" || scope === "verifier") this.store.codeVerifier = null;
    if (scope === "all" || scope === "discovery") this.store.discoveryState = null;
    this.persist();
  }

  persist() {
    writeAuthStore(this.store, this.file);
  }
}

export function explainAuthError(error) {
  const message = error instanceof Error ? error.message : "Sign-in failed";
  if (/dynamic client registration/i.test(message)) {
    return "This authorization server does not support dynamic client registration. Create a Zoho API Console client with redirect http://127.0.0.1:33418/callback, set ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET in .env, then run npm run zoho:login again.";
  }
  if (error instanceof LoginRequiredError) return error.message;
  return message.replace(/https?:\/\/\S+/gi, "[redacted-url]");
}

/**
 * One-time browser login. Saves client registration and tokens to the auth file.
 * `openBrowser` and `fetchFn` are injection points for tests.
 */
export async function loginWithBrowser({ mcpUrl, openBrowser = defaultOpen, fetchFn, port = oauthPort() } = {}) {
  if (!mcpUrl) throw new Error("Set ZOHO_INVENTORY_MCP_URL in .env (see .env.example).");
  const provider = new ZohoAuthProvider({ redirectUrl: callbackUrl(port), interactive: true, file: authFile() });
  const pending = waitForCallback({ port, expectedState: () => provider.currentState() });
  await pending.ready;
  const events = [];
  provider.onRedirect = (url) => {
    events.push(String(url));
    openBrowser(url);
  };
  try {
    try {
      await connectOnce(mcpUrl, provider, fetchFn);
      pending.close();
      return { alreadySignedIn: true, events };
    } catch (error) {
      if (!isUnauthorized(error)) throw error;
    }
    const code = await pending.done;
    const exchange = new StreamableHTTPClientTransport(new URL(mcpUrl), { authProvider: provider, fetch: fetchFn });
    await exchange.finishAuth(code);
    await connectOnce(mcpUrl, provider, fetchFn);
    return { alreadySignedIn: false, events };
  } catch (error) {
    const wrapped = new Error(explainAuthError(error));
    wrapped.cause = error;
    throw wrapped;
  } finally {
    pending.close();
  }
}

async function connectOnce(mcpUrl, provider, fetchFn) {
  const client = new Client({ name: "inventory-sync", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), { authProvider: provider, fetch: fetchFn });
  try {
    await client.connect(transport);
  } finally {
    await client.close().catch(() => undefined);
  }
}

function isUnauthorized(error) {
  return error instanceof UnauthorizedError || error?.name === "UnauthorizedError" || error?.code === 401;
}

export function defaultOpen(url) {
  const href = String(url);
  if (process.platform === "darwin") {
    console.log("Opening the authorization page in your browser.");
    const child = spawn("open", [href], { stdio: "ignore", detached: true });
    child.on("error", () => undefined);
    child.unref();
  }
  console.log("If it does not open, paste this URL into your browser:");
  console.log(href);
}

export function waitForCallback({ port, expectedState, timeoutMs = 5 * 60 * 1000 }) {
  let server;
  let settled = false;
  let markReady = () => undefined;
  const ready = new Promise((resolve) => {
    markReady = resolve;
  });
  const done = new Promise((resolve, reject) => {
    server = http.createServer((request, response) => {
      const url = new URL(request.url || "/", callbackUrl(port));
      if (url.pathname !== "/callback") {
        response.writeHead(404);
        response.end("Not found");
        return;
      }
      const error = url.searchParams.get("error");
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (error || !code) {
        response.writeHead(400, { "content-type": "text/html; charset=utf-8" });
        response.end("<!doctype html><title>Sign-in failed</title><p>Sign-in failed. Return to the terminal.</p>");
        if (!settled) {
          settled = true;
          reject(new Error("Sign-in was cancelled."));
        }
        return;
      }
      const expected = expectedState?.();
      if (expected && state !== expected) {
        response.writeHead(400, { "content-type": "text/html; charset=utf-8" });
        response.end("<!doctype html><title>Sign-in failed</title><p>Sign-in failed. Return to the terminal.</p>");
        if (!settled) {
          settled = true;
          reject(new Error("Sign-in state did not match. Run npm run zoho:login again."));
        }
        return;
      }
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end("<!doctype html><title>Signed in</title><p>Signed in. You can close this window.</p>");
      if (!settled) {
        settled = true;
        resolve(code);
      }
    });
    server.on("error", (error) => {
      if (!settled) {
        settled = true;
        if (error.code === "EADDRINUSE") {
          reject(new Error(`Port ${port} is already in use. Set ZOHO_OAUTH_PORT to a free port and use that same port in the API console redirect URL.`));
        } else {
          reject(error);
        }
      }
    });
    server.listen(port, "127.0.0.1", () => markReady());
  });
  const timer = setTimeout(() => {
    if (!settled) {
      settled = true;
      server?.close();
    }
  }, timeoutMs);
  if (typeof timer.unref === "function") timer.unref();
  return {
    ready,
    done,
    close() {
      clearTimeout(timer);
      server?.close();
    },
  };
}

export function markFeedAuthError(message = "Run npm run zoho:login", file = feedPath()) {
  const existing = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : readExampleFeed();
  existing.source = {
    ...existing.source,
    status: "error",
    message,
  };
  const temporary = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temporary, `${JSON.stringify(existing, null, 2)}\n`);
  fs.renameSync(temporary, file);
}

function readExampleFeed() {
  const example = path.resolve("public/data/inventory.example.json");
  if (fs.existsSync(example)) return JSON.parse(fs.readFileSync(example, "utf8"));
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    generatedAt: now,
    source: { system: "zoho-inventory", organizationId: "example", lastSyncAt: now, status: "ok", message: null },
    dimensions: {
      family: [],
      condition: [
        { id: "New", label: "New" },
        { id: "Relay", label: "Relay" },
      ],
      section: [],
      grade: [],
      productType: [],
      finish: [],
      length: [],
      base: [],
      region: [],
    },
    warehouses: [],
    skus: [],
    stock: [],
  };
}

function feedPath() {
  return path.resolve(process.env.INVENTORY_FEED_PATH || "public/data/inventory.json");
}

export function savedAccess(store = readAuthStore()) {
  return store.tokens?.[ACCESS] ?? null;
}

export function savedRefresh(store = readAuthStore()) {
  return store.tokens?.[REFRESH] ?? null;
}

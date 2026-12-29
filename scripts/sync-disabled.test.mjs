import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { SYNC_DISABLED_MESSAGE, isSyncDisabled, loadEnvFile } from "../shared/load-env.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const syncScript = path.join(root, "scripts/sync-inventory.mjs");
const watchScript = path.join(root, "scripts/sync-watch.mjs");

const saved = {
  feed: '{"saved":true}\n',
  items: '{"ids":["example-item"]}\n',
  budget: '{"day":"2026-01-01","calls":3}\n',
  locations: '{"Example Yard A":"loc-a"}\n',
};

test("the kill switch accepts 1, true, and yes", () => {
  for (const value of ["1", "true", "TRUE", " yes ", "Yes"]) {
    assert.equal(isSyncDisabled({ ZOHO_SYNC_DISABLED: value }), true, value);
  }
  for (const value of ["", "0", "false", "no", "on"]) {
    assert.equal(isSyncDisabled({ ZOHO_SYNC_DISABLED: value }), false, value);
  }
  assert.equal(isSyncDisabled({}), false);
});

test("an enabled sync reaches the local server", async () => {
  const result = await runDisabled("sync", {});
  assert.ok(result.hits > 0, result.stderr || result.stdout);
});

test("disabled sync makes zero Zoho calls and leaves saved files alone", async () => {
  const result = await runDisabled("sync", { ZOHO_SYNC_DISABLED: "1" });
  assert.equal(result.code, 0);
  assert.equal(result.hits, 0);
  assert.match(result.stdout, new RegExp(escape(SYNC_DISABLED_MESSAGE)));
  assert.deepEqual(result.files, saved);
});

test("sync reads the kill switch from .env", async () => {
  const result = await runDisabled("sync", {}, "ZOHO_SYNC_DISABLED=yes\n");
  assert.equal(result.code, 0);
  assert.equal(result.hits, 0);
  assert.match(result.stdout, new RegExp(escape(SYNC_DISABLED_MESSAGE)));
  assert.deepEqual(result.files, saved);
});

test("disabled watch exits without a Zoho call", async () => {
  const result = await runDisabled("watch", { ZOHO_SYNC_DISABLED: "true" });
  assert.equal(result.code, 0);
  assert.equal(result.hits, 0);
  assert.equal(result.stdout.split(SYNC_DISABLED_MESSAGE).length - 1, 1);
  assert.deepEqual(result.files, saved);
});

test("watch reads the kill switch from .env on startup", async () => {
  const result = await runDisabled("watch", {}, "ZOHO_SYNC_DISABLED=1\n");
  assert.equal(result.code, 0);
  assert.equal(result.hits, 0);
  assert.match(result.stdout, new RegExp(escape(SYNC_DISABLED_MESSAGE)));
});

test("loadEnvFile does not override a variable already in the environment", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "env-"));
  const file = path.join(dir, ".env");
  fs.writeFileSync(file, "ZOHO_SYNC_DISABLED=1\n");
  const previous = process.env.ZOHO_SYNC_DISABLED;
  process.env.ZOHO_SYNC_DISABLED = "0";
  try {
    loadEnvFile(file);
    assert.equal(process.env.ZOHO_SYNC_DISABLED, "0");
  } finally {
    if (previous === undefined) delete process.env.ZOHO_SYNC_DISABLED;
    else process.env.ZOHO_SYNC_DISABLED = previous;
  }
});

function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function runDisabled(kind, extraEnv, envFile) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-off-"));
  writeSaved(dir);
  if (envFile) fs.writeFileSync(path.join(dir, ".env"), envFile);
  const authFile = path.join(dir, "auth.json");
  const access = ["access", "token"].join("_");
  fs.writeFileSync(authFile, JSON.stringify({ tokens: { [access]: "example-access" } }));

  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    res.writeHead(500);
    res.end("unexpected zoho call");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  const env = { ...process.env, ...extraEnv };
  delete env.ZOHO_SYNC_DISABLED;
  Object.assign(env, extraEnv);
  env.ZOHO_INVENTORY_MCP_URL = `http://127.0.0.1:${port}/mcp`;
  env.ZOHO_ORG_ID = "example-org";
  env.ZOHO_AUTH_FILE = authFile;

  const script = kind === "watch" ? watchScript : syncScript;
  const args = kind === "watch" ? [script] : ["--experimental-strip-types", script];
  try {
    const child = await spawnDone(process.execPath, args, { cwd: dir, env, timeoutMs: 8000 });
    return { ...child, hits: hits.length, files: readSaved(dir) };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function writeSaved(dir) {
  fs.mkdirSync(path.join(dir, "public/data"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".cache-not"), { recursive: true });
  fs.writeFileSync(path.join(dir, "public/data/inventory.json"), saved.feed);
  fs.writeFileSync(path.join(dir, ".cache-not/zoho-items.local.json"), saved.items);
  fs.writeFileSync(path.join(dir, ".cache-not/zoho-budget.local.json"), saved.budget);
  fs.writeFileSync(path.join(dir, ".cache-not/zoho-locations.local.json"), saved.locations);
}

function readSaved(dir) {
  return {
    feed: fs.readFileSync(path.join(dir, "public/data/inventory.json"), "utf8"),
    items: fs.readFileSync(path.join(dir, ".cache-not/zoho-items.local.json"), "utf8"),
    budget: fs.readFileSync(path.join(dir, ".cache-not/zoho-budget.local.json"), "utf8"),
    locations: fs.readFileSync(path.join(dir, ".cache-not/zoho-locations.local.json"), "utf8"),
  };
}

function spawnDone(command, args, { cwd, env, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`timed out\n${stdout}\n${stderr}`));
    }, timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

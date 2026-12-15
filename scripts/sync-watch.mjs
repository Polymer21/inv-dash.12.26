import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RATE_LIMIT_EXIT, RATE_LIMIT_MESSAGE, SYNC_INTERVAL_MS, cacheIsFresh, nextBlockBackoff } from "../shared/sync-pace.mjs";
import { readItemCache } from "../shared/sync-run.mjs";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "sync-inventory.mjs");
let backoffMs = 0;
let running = false;
let timer;

export function watchDecision({ cache, now = Date.now(), exitCode = null, backoffMs: prior = 0 }) {
  if (exitCode === RATE_LIMIT_EXIT) {
    const wait = nextBlockBackoff(prior);
    return { action: "backoff", wait, backoffMs: wait };
  }
  if (exitCode != null) {
    return { action: "wait", wait: SYNC_INTERVAL_MS, backoffMs: 0, failed: exitCode !== 0 };
  }
  if (cacheIsFresh(cache, now, SYNC_INTERVAL_MS)) {
    return { action: "skip", wait: SYNC_INTERVAL_MS, backoffMs: 0 };
  }
  return { action: "sync", wait: SYNC_INTERVAL_MS, backoffMs: 0 };
}

function schedule(ms, exitCode) {
  clearTimeout(timer);
  timer = setTimeout(() => wake(exitCode), ms);
}

function wake(exitCode) {
  const decision = watchDecision({ cache: readItemCache(), exitCode, backoffMs });
  backoffMs = decision.backoffMs;
  if (decision.action === "backoff") {
    console.error(RATE_LIMIT_MESSAGE);
    console.error(`Next sync in ${Math.round(decision.wait / 60000)} minutes.`);
    schedule(decision.wait, null);
    return;
  }
  if (decision.action === "wait") {
    if (decision.failed) console.error("Sync did not complete. The dashboard keeps serving the last good feed.");
    schedule(decision.wait, null);
    return;
  }
  if (decision.action === "skip") {
    console.log("Inventory cache is fresh. Skipping sync.");
    schedule(decision.wait, null);
    return;
  }
  if (running) return;
  running = true;
  const child = spawn(process.execPath, ["--experimental-strip-types", script], { stdio: "inherit" });
  child.on("exit", (code) => {
    running = false;
    wake(code ?? 1);
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) wake(null);

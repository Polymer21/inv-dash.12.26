import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SYNC_DISABLED_MESSAGE, isSyncDisabled, loadEnvFile } from "../shared/load-env.mjs";
import {
  DAILY_LIMIT_EXIT,
  DAILY_LIMIT_MESSAGE,
  RATE_LIMIT_EXIT,
  RATE_LIMIT_MESSAGE,
  SYNC_INTERVAL_MS,
  cacheIsFresh,
  msUntilNextUtcDay,
  nextBlockBackoff,
} from "../shared/sync-pace.mjs";
import { readItemCache } from "../shared/sync-run.mjs";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "sync-inventory.mjs");
let backoffMs = 0;
let running = false;
let timer;

export function watchDecision({ cache, now = Date.now(), exitCode = null, backoffMs: prior = 0, intervalMs = SYNC_INTERVAL_MS }) {
  if (exitCode === DAILY_LIMIT_EXIT) {
    return { action: "wait-utc", wait: msUntilNextUtcDay(now), backoffMs: prior };
  }
  if (exitCode === RATE_LIMIT_EXIT) {
    const wait = nextBlockBackoff(prior);
    return { action: "backoff", wait, backoffMs: wait };
  }
  if (exitCode === 0) {
    return { action: "wait", wait: intervalMs, backoffMs: 0, failed: false };
  }
  if (exitCode != null) {
    return { action: "wait", wait: intervalMs, backoffMs: prior, failed: true };
  }
  if (prior > 0) return { action: "sync", wait: intervalMs, backoffMs: prior };
  if (cacheIsFresh(cache, now, intervalMs)) {
    return { action: "skip", wait: intervalMs, backoffMs: 0 };
  }
  return { action: "sync", wait: intervalMs, backoffMs: 0 };
}

function schedule(ms, exitCode) {
  clearTimeout(timer);
  timer = setTimeout(() => wake(exitCode), ms);
}

function wake(exitCode) {
  loadEnvFile();
  if (isSyncDisabled()) {
    console.log(SYNC_DISABLED_MESSAGE);
    process.exit(0);
  }
  const decision = watchDecision({ cache: readItemCache(), exitCode, backoffMs });
  backoffMs = decision.backoffMs;
  if (decision.action === "backoff") {
    console.error(RATE_LIMIT_MESSAGE);
    console.error(`Next sync in ${Math.round(decision.wait / 60000)} minutes.`);
    schedule(decision.wait, null);
    return;
  }
  if (decision.action === "wait-utc") {
    console.error(DAILY_LIMIT_MESSAGE);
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

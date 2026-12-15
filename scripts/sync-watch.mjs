import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "sync-inventory.mjs");
const INTERVAL_MS = 10 * 60 * 1000;
let running = false;

function run() {
  if (running) return;
  running = true;
  const child = spawn(process.execPath, ["--experimental-strip-types", script], { stdio: "inherit" });
  child.on("exit", (code) => {
    running = false;
    if (code !== 0) console.error("Sync did not complete. The dashboard keeps serving the last good feed.");
  });
}

run();
setInterval(run, INTERVAL_MS);

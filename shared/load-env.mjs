import fs from "node:fs";
import path from "node:path";

export const SYNC_DISABLED_MESSAGE = "Zoho sync disabled (ZOHO_SYNC_DISABLED=1); serving saved data.";

/** Load `.env` without overriding variables already set in the process. */
export function loadEnvFile(file = path.resolve(".env")) {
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

/** True when ZOHO_SYNC_DISABLED is 1, true, or yes. */
export function isSyncDisabled(env = process.env) {
  const value = String(env.ZOHO_SYNC_DISABLED ?? "")
    .trim()
    .toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

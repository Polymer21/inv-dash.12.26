import fs from "node:fs";
import path from "node:path";
import { loginWithBrowser } from "./zoho-oauth.mjs";

loadEnvFile();

try {
  console.log("Waiting for browser sign-in.");
  const result = await loginWithBrowser({ mcpUrl: process.env.ZOHO_INVENTORY_MCP_URL });
  if (result.alreadySignedIn) {
    console.log("Already signed in. Saved credentials are still valid.");
  } else {
    console.log("Signed in. Saved credentials for later syncs.");
  }
  console.log("Run npm run dev:all when you are ready.");
  process.exit(0);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Sign-in failed");
  process.exit(1);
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

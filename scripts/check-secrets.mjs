import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const host = ["zoho", "mcp", "com"].join("");
const hostRe = new RegExp(host, "i");
const tokenMarkers = [["access", "token"].join("_"), ["refresh", "token"].join("_")];

export function contentHasBlockedSecret(text) {
  if (hostRe.test(text)) return true;
  return tokenMarkers.some((marker) => text.includes(marker));
}
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const history = process.argv.includes("--history");
let failed = false;

function fail(message) {
  console.error(message);
  failed = true;
}

function forbiddenName(file) {
  const name = file.replaceAll("\\", "/");
  if (name === ".env.example" || name.endsWith("/.env.example")) return false;
  if (name.endsWith("inventory.example.json") || name.endsWith("warehouses.example.json")) return false;
  if (/(^|\/)\.env($|\.)/.test(name)) return true;
  if (/(^|\/)inventory\.json$/.test(name)) return true;
  if (/(^|\/)warehouses\.local\.json$/.test(name)) return true;
  if (name.includes("sync-cache/")) return true;
  if (name === ".zoho-auth.json" || name.endsWith("/.zoho-auth.json")) return true;
  return false;
}

function git(command) {
  return execSync(command, { encoding: "utf8", maxBuffer: 64_000_000 });
}

if (isMain && history) {
  const names = git("git log --all --pretty=format: --name-only --diff-filter=A");
  for (const file of names.split("\n").map((line) => line.trim()).filter(Boolean)) {
    if (forbiddenName(file)) fail(`History includes a forbidden file: ${file}`);
  }
  const tracked = git("git ls-files -z").split("\0").filter(Boolean);
  for (const file of tracked) {
    if (forbiddenName(file)) fail(`Tracked forbidden file: ${file}`);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) continue;
    const bytes = fs.readFileSync(file);
    if (bytes.includes(0)) continue;
    if (contentHasBlockedSecret(bytes.toString("utf8"))) fail(`Tracked file contains a blocked secret: ${file}`);
  }
  try {
    git(`git grep -I -F -i -e ${host} $(git rev-list --all)`);
    fail("Git history contains a blocked host.");
  } catch (error) {
    if (error.status !== 1) throw error;
  }
  for (const marker of tokenMarkers) {
    try {
      git(`git grep -I -F -e ${marker} $(git rev-list --all)`);
      fail("Git history contains a blocked token field.");
    } catch (error) {
      if (error.status !== 1) throw error;
    }
  }
} else if (isMain) {
  const listed = git("git diff --cached --name-only --diff-filter=ACMR -z");
  for (const file of listed.split("\0").filter(Boolean)) {
    if (forbiddenName(file)) {
      fail(`Refusing to commit ${file}`);
      continue;
    }
    let text = "";
    try {
      text = git(`git show ${JSON.stringify(`:${file}`)}`);
    } catch {
      continue;
    }
    if (contentHasBlockedSecret(text)) fail(`Refusing to commit ${file}: contains a blocked secret`);
  }
}

if (isMain) {
  if (failed) process.exit(1);
  console.log(history ? "Secret history scan passed." : "Staged secret check passed.");
}

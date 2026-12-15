import { execSync } from "node:child_process";
import fs from "node:fs";

const host = ["zoho", "mcp", "com"].join("");
const hostRe = new RegExp(host, "i");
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
  return false;
}

function git(command) {
  return execSync(command, { encoding: "utf8", maxBuffer: 64_000_000 });
}

if (history) {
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
    if (hostRe.test(bytes.toString("utf8"))) fail(`Tracked file contains a blocked host: ${file}`);
  }
  try {
    git(`git grep -I -F -i -e ${host} $(git rev-list --all)`);
    fail("Git history contains a blocked host.");
  } catch (error) {
    if (error.status !== 1) throw error;
  }
} else {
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
    if (hostRe.test(text)) fail(`Refusing to commit ${file}: contains a blocked host`);
  }
}

if (failed) process.exit(1);
console.log(history ? "Secret history scan passed." : "Staged secret check passed.");

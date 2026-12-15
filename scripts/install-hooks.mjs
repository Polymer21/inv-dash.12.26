import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const hook = ".githooks/pre-commit";
const require = createRequire(import.meta.url);

if (!fs.existsSync(hook)) {
  console.error(`Missing ${hook}`);
  process.exit(1);
}
fs.chmodSync(hook, 0o755);
execSync("git config core.hooksPath .githooks");
const configured = execSync("git config --get core.hooksPath", { encoding: "utf8" }).trim();
if (configured !== ".githooks") {
  console.error(`git config core.hooksPath is ${configured || "(unset)"}, expected .githooks`);
  process.exit(1);
}
execSync(`sh -n ${hook}`);
console.log("Pre-commit hook installed at .githooks/pre-commit");

try {
  const esbuild = require("esbuild");
  esbuild.transformSync("const value = 1", {});
  console.log("esbuild binary is usable.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  console.error("esbuild binary is missing. Run: npm rebuild esbuild");
  process.exit(1);
}

const resolved = path.resolve(hook);
if ((fs.statSync(resolved).mode & 0o111) === 0) {
  console.error(`${hook} is not executable`);
  process.exit(1);
}
console.log("Hook check passed.");

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadWarehouseConfig, readIgnoreNames } from "./sync-inventory.mjs";

test("a missing warehouse file keeps locations instead of the example yards", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yards-"));
  const example = path.join(dir, "warehouses.example.json");
  fs.writeFileSync(
    example,
    JSON.stringify({
      warehouses: [{ id: "example-yard-a", name: "Example Yard A" }],
      ignoreLocations: ["Example Ignore Bin"],
    }),
  );
  const warnings = [];
  const config = loadWarehouseConfig(path.join(dir, "missing.json"), example, (message) => warnings.push(message));
  assert.equal(config.unmapped, true);
  assert.deepEqual(config.warehouses, []);
  assert.ok(config.ignoreLocations.includes("Dropship"));
  assert.ok(config.ignoreLocations.includes("Example Ignore Bin"));
  assert.match(warnings[0], /warehouses\.local\.json is missing/);
});

test("ignore names are read from the local list", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ignore-"));
  const file = path.join(dir, "ignore-items.local.json");
  fs.writeFileSync(file, JSON.stringify({ names: [" Example Ignored Widget ", ""] }));
  assert.deepEqual(readIgnoreNames(file), ["Example Ignored Widget"]);
});

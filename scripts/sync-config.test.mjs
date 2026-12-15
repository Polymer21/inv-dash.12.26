import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadWarehouseConfig, readIgnoreNames } from "./sync-inventory.mjs";

test("a missing warehouse file keeps locations and skips none by name", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yards-"));
  const warnings = [];
  const config = loadWarehouseConfig(path.join(dir, "missing.json"), (message) => warnings.push(message));
  assert.equal(config.unmapped, true);
  assert.deepEqual(config.warehouses, []);
  assert.deepEqual(config.ignoreLocations, []);
  assert.match(warnings[0], /warehouses\.local\.json is missing/);
});

test("skipped locations come only from the local warehouse file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yards-"));
  const local = path.join(dir, "warehouses.local.json");
  fs.writeFileSync(
    local,
    JSON.stringify({
      ignoreLocations: [" Example Overflow Lot "],
      warehouses: [{ id: "example-yard-a", name: "Example Yard A" }],
    }),
  );
  const config = loadWarehouseConfig(local, () => undefined);
  assert.equal(config.unmapped, false);
  assert.deepEqual(config.ignoreLocations, ["Example Overflow Lot"]);
});

test("ignore names are read from the local list", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ignore-"));
  const file = path.join(dir, "ignore-items.local.json");
  fs.writeFileSync(file, JSON.stringify({ names: [" Example Ignored Widget ", ""] }));
  assert.deepEqual(readIgnoreNames(file), ["Example Ignored Widget"]);
});

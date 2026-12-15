import assert from "node:assert/strict";
import test from "node:test";
import { bubbleDiameter, legendValues } from "./scale.mjs";

test("diameter is sqrt-area, renormalized to the filtered max, and clamped", () => {
  assert.equal(bubbleDiameter(6120, 6120), 64);
  assert.equal(bubbleDiameter(0, 6120), 0);
  const kansas = bubbleDiameter(3840, 6120);
  assert.ok(Math.abs(kansas - 64 * Math.sqrt(3840 / 6120)) < 1e-9);
  assert.equal(bubbleDiameter(1, 100000), 8);
  assert.equal(bubbleDiameter(50, 50), 64);
});

test("legend stops for a 6,120 max match the design scale", () => {
  assert.deepEqual(legendValues(6120), [6000, 3000, 1000]);
});

test("legend stops stay at or under the current max and shrink with it", () => {
  for (const max of [765, 1765, 64, 12.5]) {
    const values = legendValues(max);
    assert.ok(values.length >= 1, String(max));
    assert.ok(values.every((value, index) => value <= max && (index === 0 || value < values[index - 1])));
  }
  assert.deepEqual(legendValues(0), []);
});

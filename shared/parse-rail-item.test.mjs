import assert from "node:assert/strict";
import test from "node:test";
import { parseRailItem } from "./parse-rail-item.mjs";

test("Rail115 Standard 40 N is new standard 40 foot base 115", () => {
  const parsed = parseRailItem({ name: "Rail115 Standard 40 N" });
  assert.equal(parsed.railBase, "115");
  assert.equal(parsed.condition, "new");
  assert.equal(parsed.relayGrade, null);
  assert.equal(parsed.productType, "standard");
  assert.equal(parsed.productTypeLabel, "Standard");
  assert.equal(parsed.length, "40");
});

test("Rail 132 R1 is relay grade R1 with no product token", () => {
  const parsed = parseRailItem({ name: "Rail 132 R1" });
  assert.equal(parsed.railBase, "132");
  assert.equal(parsed.condition, "relay");
  assert.equal(parsed.relayGrade, "R1");
  assert.equal(parsed.productType, "other");
  assert.equal(parsed.length, null);
});

test("description prefix wins over the name suffix", () => {
  const newer = parseRailItem({ name: "Rail 136 R2", description: "New - example lot" });
  assert.equal(newer.condition, "new");
  assert.equal(newer.relayGrade, null);

  const relay = parseRailItem({ name: "Rail136 IQ-F Blank 80 N", description: "Relay - example lot" });
  assert.equal(relay.condition, "relay");
  assert.equal(relay.relayGrade, null);
  assert.equal(relay.productType, "iq-f-blank");
  assert.equal(relay.length, "80");
});

test("product tokens prefer the longer IQ-F Blank match and keep relay grade", () => {
  const parsed = parseRailItem({ name: "Rail136 IQ-F Blank 80 R2" });
  assert.equal(parsed.railBase, "136");
  assert.equal(parsed.condition, "relay");
  assert.equal(parsed.relayGrade, "R2");
  assert.equal(parsed.productType, "iq-f-blank");
  assert.equal(parsed.productTypeLabel, "IQ-F Blank");
  assert.equal(parsed.length, "80");
});

test("remaining product tokens and lengths", () => {
  const cases = [
    ["Rail 115 IQ Blank 60 N", "iq-blank", "60", "new"],
    ["Rail115 Head Hardened 40 N", "head-hardened", "40", "new"],
    ["Rail 132 Drilled 80 R3", "drilled", "80", "relay"],
    ["Rail141 MIX 40 N", "mix", "40", "new"],
    ["Rail 115 NTBP R1", "ntbp", null, "relay"],
    ["Rail132 COMP 60 N", "comp", "60", "new"],
  ];
  for (const [name, productType, length, condition] of cases) {
    const parsed = parseRailItem({ name });
    assert.equal(parsed.productType, productType, name);
    assert.equal(parsed.length, length, name);
    assert.equal(parsed.condition, condition, name);
  }
  assert.equal(parseRailItem({ name: "Rail 132 Drilled 80 R3" }).relayGrade, "R3");
});

test("items without a rail size or condition stay unresolved", () => {
  const parsed = parseRailItem({ name: "Widget 40", description: "Spare" });
  assert.equal(parsed.railBase, null);
  assert.equal(parsed.condition, null);
});

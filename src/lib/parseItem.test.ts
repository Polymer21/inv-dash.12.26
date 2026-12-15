import assert from "node:assert/strict";
import test from "node:test";
import { conditionOf, parseItem } from "./parseItem.ts";
import { baseWidthOf } from "./railBaseWidth.ts";

test("section label wins over the nominal size", () => {
  const ra = parseItem("Rail90RA R1");
  assert.equal(ra.family, "Rail");
  assert.equal(ra.section, 90);
  assert.equal(ra.sectionLabel, "90RA");
  assert.equal(ra.base, "5 1/8");
  assert.equal(ra.condition, "Relay");
  assert.equal(ra.grade, "R1");

  const coded = parseItem("Rail9040 R2");
  assert.equal(coded.section, 90);
  assert.equal(coded.sectionLabel, "9040");
  assert.equal(coded.base, "5 3/8");

  assert.equal(parseItem("Rail105DY R1").base, "5 1/2");
  assert.equal(parseItem("Rail105 Standard N").base, "5 3/8");
  assert.equal(parseItem("Rail9030 R1").base, "4 49/64");
  assert.equal(parseItem("Rail10035 N").base, "5 9/64");
  assert.equal(parseItem("Rail8520 R1").section, 85);
  assert.equal(parseItem("Rail8520 R1").base, "4 7/8");
});

test("plain sizes use the AREA/ASCE default", () => {
  const standard = parseItem("Rail115 Standard 40 N", "Relay - example");
  assert.equal(standard.section, 115);
  assert.equal(standard.sectionLabel, "115");
  assert.equal(standard.base, "5 1/2");
  assert.equal(standard.condition, "New");
  assert.equal(standard.length, "40");
  assert.equal(standard.productType, "Standard");

  assert.equal(parseItem("Rail136 Standard 40 N").base, "6");
  assert.equal(parseItem("Rail 132 R1").section, 132);
  assert.equal(parseItem("Rail 132 R1").base, "6");
  assert.equal(parseItem("Rail141 Blank 40 N").base, "6");
  assert.equal(parseItem("Rail110 Standard N").base, "5 1/2");
  assert.equal(parseItem("Rail119 Standard N").base, "5 1/2");
  assert.equal(baseWidthOf("nope", 50), null);
  assert.equal(parseItem("Rail50 Standard N").base, null);
});

test("transition rail uses the first size for base width", () => {
  const item = parseItem("Transition 112-136", "40 PER");
  assert.equal(item.family, "Transition Rail");
  assert.equal(item.section, 112);
  assert.equal(item.sectionLabel, "112-136");
  assert.equal(item.base, "5 1/2");
  assert.equal(item.length, "40");
});

test("the name decides condition when it disagrees with the description", () => {
  assert.equal(conditionOf("Rail115 Standard 40 N", "Relay - example"), "New");
  assert.equal(conditionOf("Rail 132 R1", "New - example"), "Relay");
  assert.equal(conditionOf("Rail115 Standard", "New - example"), "New");
  assert.equal(conditionOf("Rail115 Standard", ""), null);
});

import fs from "node:fs";
import { buildFeed } from "../shared/build-feed.mjs";

const config = JSON.parse(fs.readFileSync("config/warehouses.example.json", "utf8"));
const items = [
  {
    sku: "DEMO-1001",
    name: "Rail115 Standard 40 N",
    description: "New - 40'",
    locations: [
      { name: "Example Yard A", onHand: 180, lastModified: "2026-12-14T18:00:00.000Z" },
      { name: "Example Yard B", onHand: 40, lastModified: "2026-12-14T19:00:00.000Z" },
    ],
  },
  { sku: "DEMO-1002", name: "Rail90RA R1", description: "Relay 1", locations: [{ name: "Example Yard A", onHand: 95 }] },
  { sku: "DEMO-1003", name: "Rail9040 R2", locations: [{ name: "Example Yard B", onHand: 60 }] },
  {
    sku: "DEMO-1004",
    name: "Rail136 Standard 80 N",
    description: "New - Head Hardened",
    locations: [
      { name: "Example Yard A", onHand: 220 },
      { name: "Example Yard B", onHand: 30 },
    ],
  },
  { sku: "DEMO-1005", name: "Rail 132 R1", locations: [{ name: "Example Yard B", onHand: 110 }] },
  { sku: "DEMO-1006", name: "Rail141 Blank 40 N", locations: [{ name: "Example Yard A", onHand: 25 }] },
  { sku: "DEMO-1007", name: "Rail100 Blank", locations: [{ name: "Example Yard A", onHand: 18 }] },
  { sku: "DEMO-1008", name: "Transition 112-136", description: "40 PER", locations: [{ name: "Example Yard B", onHand: 14 }] },
  { sku: "DEMO-1009", name: "Rail119 IQ Blank 40 N", locations: [{ name: "Example Yard A", onHand: 44 }] },
  { sku: "DEMO-1010", name: "Rail85 Standard 40 N", locations: [{ name: "Example Yard B", onHand: 12 }] },
  { sku: "DEMO-2001", name: "CB 115-136", locations: [{ name: "Example Yard A", onHand: 16 }] },
  { sku: "DEMO-2002", name: "Frog #10 RBM", locations: [{ name: "Example Yard B", onHand: 6 }] },
  { sku: "DEMO-2003", name: "Bolts hex 1", locations: [{ name: "Example Yard A", onHand: 400 }] },
  { sku: "DEMO-2004", name: "Anchor channel", locations: [{ name: "Example Yard B", onHand: 260 }] },
  { sku: "DEMO-2005", name: "Tie 7x9", locations: [{ name: "Example Yard A", onHand: 80 }] },
  { sku: "DEMO-2006", name: "Trackspikes 6", locations: [{ name: "Example Yard B", onHand: 500 }] },
  { sku: "DEMO-2007", name: "TPDS 115", locations: [{ name: "Example Yard A", onHand: 70 }] },
  { sku: "DEMO-2008", name: "Derail sliding", locations: [{ name: "Example Yard B", onHand: 4 }] },
  { sku: "DEMO-2009", name: "Example Ignored Widget", locations: [{ name: "Example Yard A", onHand: 9 }] },
];

const feed = buildFeed({
  warehouses: config.warehouses,
  ignoreNames: ["Example Ignored Widget"],
  ignoreLocations: config.ignoreLocations,
  items,
  pulledAt: "2026-12-15T03:05:00.000Z",
  organizationId: "example",
  system: "example",
});

fs.writeFileSync("public/data/inventory.example.json", `${JSON.stringify(feed, null, 2)}\n`);
console.log(`Wrote ${feed.skus.length} example SKUs`);

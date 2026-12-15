import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const base = process.env.SCREENSHOT_BASE ?? "http://127.0.0.1:3001";
const out = path.resolve(process.env.SCREENSHOT_DIR ?? "screenshots");
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1024 }, deviceScaleFactor: 1 });

await page.goto(`${base}/inventory?family=Rail&added=base`, { waitUntil: "networkidle" });
await page.getByText("Product family").first().waitFor();
await page.getByText("Section").first().waitFor();
await page.getByText(/^Base$/).first().waitFor();
await page.getByRole("button", { name: /Example Yard A/ }).hover();
await page.getByRole("tooltip").waitFor();
await page.screenshot({ path: path.join(out, "rail-family-1440.png") });

await page.goto(`${base}/inventory?family=Bolts`, { waitUntil: "networkidle" });
await page.getByText("Rail only").first().waitFor();
await page.screenshot({ path: path.join(out, "section-disabled-1440.png") });

await page.goto(`${base}/inventory?family=Rail&added=base`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: /Example Yard A/ }).click();
const dialog = page.getByRole("dialog", { name: "Example Yard A" });
await dialog.waitFor();
await dialog.getByRole("button", { name: "Section" }).waitFor();
await page.mouse.move(640, 30);
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(out, "drawer-section-base.png") });

async function assertNoHorizontalOverflow(width) {
  await page.setViewportSize({ width, height: 844 });
  await page.goto(`${base}/inventory?family=Rail`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Open navigation" }).waitFor();
  await page.locator(".filters-toggle").waitFor();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 1) throw new Error(`horizontal overflow ${overflow}px at ${width}px wide`);
}

await assertNoHorizontalOverflow(360);
await assertNoHorizontalOverflow(430);
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${base}/inventory?family=Rail`, { waitUntil: "networkidle" });
await page.locator(".filters-toggle").waitFor();
await page.getByText("Total units").waitFor();
await page.screenshot({ path: path.join(out, "rail-family-mobile.png") });
const scrolled = await page.evaluate(() => {
  const scroller = document.querySelector(".page");
  const map = document.querySelector(".map-card");
  if (!scroller || !map) return 0;
  scroller.scrollTop = Math.max(0, map.offsetTop - 220);
  return scroller.scrollTop;
});
if (scrolled < 1) throw new Error("mobile page did not scroll far enough to frame the map");
await page.waitForTimeout(200);
await page.screenshot({ path: path.join(out, "rail-family-mobile-2.png") });

await browser.close();
console.log(`Wrote screenshots to ${out}`);

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const base = process.env.SCREENSHOT_BASE ?? "http://127.0.0.1:3001";
const out = path.resolve(process.env.SCREENSHOT_DIR ?? "screenshots");
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1024 }, deviceScaleFactor: 1 });

await page.goto(`${base}/inventory?base=A,B&cond=new&type=t1,t2,t3&added=region`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: /Example Yard A/ }).hover();
await page.getByRole("tooltip").waitFor();
await page.screenshot({ path: path.join(out, "default-view.png") });

await page.goto(`${base}/inventory?base=A,B&cond=new&type=t1,t2,t3&added=region`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: /Example Yard B/ }).click();
await page.getByRole("dialog", { name: "Example Yard B" }).waitFor();
await page.mouse.move(640, 30);
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(out, "drilldown-drawer.png") });

await page.goto(`${base}/inventory?base=A,B&cond=new&type=t1,t2,t3&added=region`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: /Example Yard A/ }).click();
await page.getByRole("dialog", { name: "Example Yard A" }).waitFor();
await page.mouse.move(640, 30);
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(out, "drilldown-yard-a.png") });

await page.goto(`${base}/inventory?region=region-b&added=region`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: /Example Yard B/ }).waitFor();
await page.screenshot({ path: path.join(out, "narrowed-filters.png") });

await browser.close();
console.log(`Wrote screenshots to ${out}`);

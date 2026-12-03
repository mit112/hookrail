/* eslint-env node */
// Records the ~50 s dashboard walkthrough (docs/demo/hookrail-demo.mp4) against a
// running quickstart stack that has been producing traffic for 10+ minutes, so
// retries and dead letters are present:
//
//   node scripts/record-demo.mjs [http://localhost:8085]
//
// Frames come from Chromium's DevTools screencast and are encoded to H.264 with
// ffmpeg (on PATH), so no Playwright video build is needed. CHROMIUM_PATH
// overrides the browser when Playwright's own build is not downloaded.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = process.argv[2] ?? "http://localhost:8085";
const out = new URL("../../../docs/demo/hookrail-demo.mp4", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "hookrail-rec-"));
const size = { width: 1440, height: 900 };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ viewport: size });
const page = await ctx.newPage();
const pause = (s) => page.waitForTimeout(s * 1000);
const nav = (name) => page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name }).click();

// Each screencast frame is a JPEG plus the time it was painted; frames only
// arrive when the page changes, so ffmpeg's concat demuxer holds each one until
// the next.
const frames = [];
const cdp = await ctx.newCDPSession(page);
cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
  const file = join(dir, `f${String(frames.length).padStart(5, "0")}.jpg`);
  writeFileSync(file, Buffer.from(data, "base64"));
  frames.push({ file, t: metadata.timestamp });
  void cdp.send("Page.screencastFrameAck", { sessionId });
});

// 1. Live overview: the three delivery paths update every few seconds.
await page.goto(`${base}/overview`);
await page.getByRole("heading", { name: "Delivery overview" }).waitFor();
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: size.width, maxHeight: size.height });
await pause(12);

// 2. Deliveries filtered to the retry path, then one delivery's attempt timeline.
await nav("Deliveries");
await pause(3);
await page.locator("label.filter-field select").first().selectOption("retry_scheduled");
await page.getByRole("button", { name: "Filter" }).click();
await pause(4);
await page.locator("td[data-label=Delivery] a").first().click();
await pause(6);

// 3. Dead-letter queue: exhausted retries with their final errors.
await nav("Dead letter");
await pause(5);
await page.locator("td[data-label=Delivery] a").first().click();
await pause(6);

// 4. Endpoints, then back to the live overview.
await nav("Endpoints");
await pause(4);
await nav("Overview");
await pause(8);

const end = Date.now() / 1000;
await cdp.send("Page.stopScreencast");
await browser.close();

const list = frames
  .map((f, i) => `file '${f.file}'\nduration ${((frames[i + 1]?.t ?? end) - f.t).toFixed(3)}`)
  .concat(`file '${frames.at(-1).file}'`)
  .join("\n");
writeFileSync(join(dir, "frames.txt"), list + "\n");
execFileSync("ffmpeg", [
  "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "frames.txt"),
  "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "24", "-preset", "slow", "-movflags", "+faststart",
  out,
]);
rmSync(dir, { recursive: true });
console.log(`wrote ${out} from ${frames.length} frames`);

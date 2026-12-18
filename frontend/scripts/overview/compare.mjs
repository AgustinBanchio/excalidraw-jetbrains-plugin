// Run from frontend/ after the separate study build:
// node scripts/overview/compare.mjs drawing.excalidraw [repetitions]
// Set CHROME_CHANNEL=chrome to use an installed Chrome instead of Playwright Chromium.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";

const input = process.argv[2];
const repetitions = Number(process.argv[3] ?? 7);
assert(input && Number.isInteger(repetitions) && repetitions > 0 && repetitions <= 100,
  "Provide a drawing and optionally 1–100 repetitions");
const content = await readFile(input, "utf8");
const doc = JSON.parse(content);
assert(Array.isArray(doc.elements));
const output = resolve("../build/overview-results");
await mkdir(output, { recursive: true });
const folder = await mkdtemp(output + "/sample-");
console.log(folder);
const host = await preview({
  configFile: false, build: { outDir: resolve("../build/overview-study") },
  preview: { host: "127.0.0.1", port: 0, open: false }
});
const report = { repetitions, entries: [], errors: [] };
let browser;
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
  report.version = browser.version();
  // One new page per mode. Keep the viewport, drawing and movement identical.
  for (const mode of ["full", "simplified", "full-fast-pan", "simplified-fast-pan"]) {
    const page = await browser.newPage({ viewport: { width: 868, height: 858 }, deviceScaleFactor: 2 });
    page.on("pageerror", e => report.errors.push(String(e)));
    await page.addInitScript(() => {
      window.lost = 0;
      window.dirty = 0;
      document.addEventListener("contextlost", event => {
        if (event.target.matches?.(".excalidraw__canvas")) window.lost++;
      }, true);
      window.intellijExcalidraw = {
        ready() {}, themeChanged() {}, scrollApplied() {},
        sceneDirty() { window.dirty++; }, beginSceneTransfer() { window.dirty++; },
        appendSceneTransferChunk() {}, completeSceneTransfer() {}
      };
    });
    await page.goto(host.resolvedUrls.local[0]);
    await page.waitForFunction(() => window.__overviewStudy && window.excalidrawPlugin);
    await page.evaluate(json => window.excalidrawPlugin.loadFile(json, "light", 1), content);
    await page.waitForFunction(() => document.querySelector("canvas.interactive"));
    await page.waitForTimeout(1400);
    await page.evaluate(async selected => {
      const canvas = document.querySelector("canvas.interactive");
      const fiber = Object.keys(canvas).find(k => k.startsWith("__reactFiber$"));
      let editor;
      for (let node = canvas[fiber]; node; node = node.return) {
        if (node.stateNode?.state?.zoom && node.stateNode?.updateScene) {
          editor = node.stateNode;
          break;
        }
      }
      if (!editor) throw new Error("Cannot locate editor for viewport setup");
      const probe = window.__overviewStudy;
      probe.setMode(selected);
      await document.fonts.ready;
      const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now())));
      const set = zoom => editor.updateScene({
        appState: {
          zoom: { value: zoom }, scrollX: zoom === 0.55 ? 0 : 150, scrollY: zoom === 0.55 ? 0 : 1650,
          selectedElementIds: {}, shouldCacheIgnoreZoom: false
        }
      });
      const settle = async () => {
        const deadline = performance.now() + 4000;
        await frame();
        while (probe.snapshot().active) {
          if (performance.now() > deadline) throw new Error("Overview did not settle");
          await frame();
        }
      };
      let id = 0;
      const steps = [3, 9, 23, 36, 43, 39, 30, 22, 17, 13, 9, 7, 5, 4, 3, 2, 1, 1];
      window.sample = async (z, overview, capture, early) => {
        await settle();
        set(overview ? (z === 0.55 ? 0.1 : 0.55) : z);
        await frame();
        await frame();
        probe.reset();
        const canvas = document.querySelector("canvas.static");
        const visible = editor.visibleElements.length;
        const start = performance.now();
        const initial = editor.state.scrollX;
        const marks = [];
        const targets = [];
        if (overview) {
          probe.begin();
          set(z);
          marks.push(await frame());
        } else {
          for (const delta of early ? steps.slice(0, 2) : steps) {
            // Frame names and panels are DOM targets. Send every event to
            // the drawing surface, including when a label passes the cursor.
            const point = [[410, 402], [360, 370], [480, 420], [200, 400]].find(
              ([x, y]) => document.elementFromPoint(x, y) instanceof HTMLCanvasElement
            );
            if (!point) throw new Error("Cannot locate the interactive canvas");
            targets.push(point);
            window.excalidrawPlugin.scroll(delta, 0, ...point, false, ++id);
            marks.push(await frame());
          }
        }
        // Capture runs are separate from timing samples to avoid readback cost.
        const during = capture ? canvas.toDataURL() : undefined;
        await settle();
        const frames = probe.snapshot().frames;
        return {
          initial, final: editor.state.scrollX, zoom: editor.state.zoom.value, visible,
          firstMs: marks[0] - start, elapsedMs: marks.at(-1) - start,
          intervals: marks.slice(1).map((t, i) => t - marks[i]),
          frames, targets, lost: window.lost, dirty: window.dirty,
          imagesInView: editor.visibleElements.filter(el => el.type === "image").length,
          during, after: capture ? canvas.toDataURL() : undefined
        };
      };
    }, mode);

    for (const zoom of [0.1, 0.2, 0.55]) {
      const run = async (overview, capture, early = false) => {
        const data = await page.evaluate(args => window.sample(...args), [zoom, overview, capture, early]);
        assert.equal(data.lost, 0, "Canvas context was lost");
        assert.equal(data.dirty, 0, "Navigation wrote the document");
        assert.equal(data.zoom, zoom);
        if (!overview) {
          assert(Math.abs((data.initial - data.final) * zoom - (early ? 12 : 267)) < 0.01,
            JSON.stringify([mode, zoom, data.initial, data.final, data.frames.length]));
          assert.equal(data.frames.filter(f => f.kind === "pan").length, early ? 2 : 18);
        } else assert(data.frames.some(f => f.kind === "overview"));
        return data;
      };
      const overview = await run(true, false);
      const first = await run(false, false);
      const repeats = [];
      for (let i = 0; i < repetitions; i++) repeats.push(await run(false, false));
      const entry = { mode, zoom, overview, first, repeats };
      report.entries.push(entry);
      // A full pan can move all images off screen. Also capture the
      // overview after 12 px so the same landmarks are still in view.
      for (const early of zoom === 0.1 ? [false, true] : [false]) {
        const { during, after, ...sample } = await run(false, true, early);
        const prefix = mode + "-" + zoom + (early ? "-early" : "");
        entry[early ? "earlyCapture" : "capture"] = sample;
        for (const [phase, png] of Object.entries({ during, after })) {
          await writeFile(resolve(folder, prefix + "-" + phase + ".png"),
            Buffer.from(png.split(",")[1], "base64"));
        }
      }
      const times = repeats.flatMap(r => r.intervals).sort((a, b) => a - b);
      const quantile = p => times[Math.ceil(p * times.length) - 1];
      entry.intervalMs = { median: quantile(.5), p95: quantile(.95) };
      console.log(mode, zoom, first.visible, entry.intervalMs);
    }
    await page.close();
  }
  assert.deepEqual(report.errors, []);
  report.completed = true;
} finally {
  await writeFile(resolve(folder, "report.json"), JSON.stringify(report));
  await browser?.close();
  await host.close();
}

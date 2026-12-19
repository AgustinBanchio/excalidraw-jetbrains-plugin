import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { createServer } from "vite";
import { testSelectionAttachments } from "./test-selection-attachments.mjs";
import { testPanRendering } from "./test-pan-rendering.mjs";
import { testCanvasRecovery } from "./test-canvas-recovery.mjs";
import { testElementLinks } from "./test-element-links.mjs";
import { testLanguage } from "./test-language.mjs";
import { testTheme } from "./test-theme.mjs";

const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const browser = await chromium.launch({ headless: true });
let page;
try {
  page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.testBridge = { transfers: {}, updates: [], saves: [], dirty: [], documentSaves: [], serializations: 0 };
    const stringify = JSON.stringify;
    JSON.stringify = function (value, ...args) {
      if (value?.type === "excalidraw" && Array.isArray(value.elements)) window.testBridge.serializations++;
      return stringify.call(this, value, ...args);
    };
    window.intellijExcalidraw = {
      ready() {}, themeChanged() {}, browseLibrary() {}, openExternalLink() {}, scrollApplied() {},
      saveCurrentDocument(payload) { window.testBridge.documentSaves.push(payload); },
      sceneDirty(revision) { window.testBridge.dirty.push(revision); },
      saveFinished(payload) { window.testBridge.saves.push(payload); },
      beginSceneTransfer(payload) {
        const [id, revision, save, chunks] = payload.split("\n");
        window.testBridge.transfers[id] = { id, revision: Number(revision), save, chunks: Number(chunks), content: "" };
      },
      appendSceneTransferChunk(payload) {
        const separator = payload.indexOf("\n");
        window.testBridge.transfers[payload.slice(0, separator)].content += payload.slice(separator + 1);
      },
      completeSceneTransfer(id) { window.testBridge.updates.push(window.testBridge.transfers[id]); }
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => !!window.excalidrawPlugin);

  const drawing = await readFile(new URL("../../samples/hello.excalidraw", import.meta.url), "utf8");
  await page.evaluate(contents => window.excalidrawPlugin.loadFile(contents, "light", 1), drawing);
  await page.waitForTimeout(250);
  await page.evaluate(() => { window.testBridge.dirty = []; });
  const pan = () => page.evaluate(() => window.excalidrawPlugin.scroll(15, 20, 500, 300, false, 1));
  await pan();
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(() => window.testBridge.dirty.length), 0, "Panning alone must skip persistence");

  const checkUnchangedSave = async (sceneId) => {
    const result = await page.evaluate(async () => {
      const state = window.testBridge;
      const before = [state.serializations, state.updates.length, state.saves.length, state.documentSaves.length];
      await window.excalidrawPlugin.flushAndSave("save-all");
      return {
        serializations: state.serializations - before[0],
        transfers: state.updates.length - before[1],
        finished: state.saves.length - before[2],
        requests: state.documentSaves.slice(before[3])
      };
    });
    assert.deepEqual(result, { serializations: 0, transfers: 0, finished: 0, requests: ["save-all\n" + sceneId] });
  };
  await checkUnchangedSave("1");

  await page.getByTitle(/Rectangle/).click();
  await page.mouse.move(600, 300);
  await page.mouse.down();
  await page.mouse.move(700, 400, { steps: 4 });
  await page.mouse.up();
  await pan();
  await page.waitForFunction(() => window.testBridge.updates.length > 0);
  const savedIds = () => page.evaluate(() =>
    JSON.parse(window.testBridge.updates.at(-1).content).elements.map(element => element.id)
  );
  assert.equal((await savedIds()).length, 2);
  const firstTransfer = await page.evaluate(() => window.testBridge.updates.at(-1));
  assert.equal(firstTransfer.save, "0");
  await checkUnchangedSave(firstTransfer.id);
  await page.getByTestId("button-undo").click();
  await page.waitForFunction(() => window.testBridge.updates.length > 1);
  assert.deepEqual(await savedIds(), JSON.parse(drawing).elements.map(element => element.id));
  await page.getByTestId("button-redo").click();
  await page.waitForFunction(() => window.testBridge.updates.length > 2);
  assert.equal((await savedIds()).length, 2);
  await checkUnchangedSave(await page.evaluate(() => window.testBridge.updates.at(-1).id));
  const resent = await page.evaluate(async () => {
    const count = window.testBridge.updates.length;
    await window.excalidrawPlugin.flushAndSave("resend", true);
    return {
      saves: window.testBridge.updates.slice(count).map(update => update.save),
      finished: window.testBridge.saves.at(-1)
    };
  });
  assert.deepEqual(resent, { saves: ["1"], finished: "resend\n" }, "The IDE can request an unchanged scene in full");
  assert.equal((await savedIds()).length, 2);
  await page.evaluate(async () => {
    window.excalidrawPlugin.saveError("Document write failed");
    await window.excalidrawPlugin.flushAndSave("retry");
  });
  assert.equal(await page.evaluate(() => window.testBridge.saves.at(-1)), "retry\n");
  assert.equal(await page.evaluate(() => window.testBridge.updates.at(-1).save), "1");
  assert.equal((await savedIds()).length, 2);
  await checkUnchangedSave(await page.evaluate(() => window.testBridge.updates.at(-1).id));
  console.log("Panning skips persistence and preserves the first edit and its undo.");

  for (const format of ["svg", "png"]) {
    const bytes = await readFile(new URL(`../../samples/vscode/example.excalidraw.${format}`, import.meta.url));
    const contents = bytes.toString(format === "png" ? "base64" : "utf8");
    const result = await page.evaluate(async ({ contents, format }) => {
      const { decodeDrawing, encodeDrawing, base64ToBytes } = await import("/src/fileCodec.ts");
      const scene = await decodeDrawing(contents, format, "light");
      const count = scene.elements.length;
      const fileIds = Object.keys(scene.files);
      scene.elements[0] = { ...scene.elements[0], x: scene.elements[0].x + 123 };
      const output = await encodeDrawing(JSON.stringify(scene), format);
      const reopened = await decodeDrawing(output, format, "light");
      const blob = new Blob([format === "png" ? base64ToBytes(output) : output], {
        type: format === "png" ? "image/png" : "image/svg+xml"
      });
      const image = new Image();
      const url = URL.createObjectURL(blob);
      image.src = url;
      await image.decode();
      URL.revokeObjectURL(url);
      return {
        count, reopenedCount: reopened.elements.length,
        expectedX: scene.elements[0].x, actualX: reopened.elements[0].x,
        fileIds, reopenedFileIds: Object.keys(reopened.files),
        changed: output !== contents,
        width: image.naturalWidth, height: image.naturalHeight
      };
    }, { contents, format });
    assert.ok(result.count > 0);
    assert.equal(result.reopenedCount, result.count);
    assert.equal(result.expectedX, result.actualX);
    assert.deepEqual(result.reopenedFileIds, result.fileIds);
    assert.ok(result.changed && result.width > 0 && result.height > 0);
    console.log(`${format}: upstream example loads, edits, renders and reopens (${result.count} elements, ${result.fileIds.length} embedded assets).`);

    // Exercise the real editor: unchanged saves, automatic image saves, and Ctrl+S.
    await page.evaluate(async ({ contents, format }) => {
      await window.excalidrawPlugin.loadFile(contents, "light", format === "svg" ? 10 : 20, format);
    }, { contents, format });
    await page.waitForTimeout(250);
    await checkUnchangedSave(format === "svg" ? "10" : "20");
    await page.evaluate(async () => {
      window.excalidrawPlugin.saveError("Retry with original bytes");
      await window.excalidrawPlugin.flushAndSave("retry-image");
    });
    const unedited = await page.evaluate(() => window.testBridge.updates.at(-1).content);
    assert.equal(unedited, contents, "An unchanged image should retain its original bytes");
    await page.getByTitle(/Rectangle/).click();
    await page.mouse.move(500, 420);
    await page.mouse.down();
    await page.mouse.move(600, 490, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(({ old, revision }) => window.testBridge.updates.some((update) => update.revision === revision && update.save === "1" && update.content !== old), { old: contents, revision: format === "svg" ? 10 : 20 });
    const saved = await page.evaluate(async ({ format, contents }) => {
      const { decodeDrawing } = await import("/src/fileCodec.ts");
      const updates = window.testBridge.updates.filter((update) => update.revision === (format === "svg" ? 10 : 20));
      const update = updates.filter((item) => item.save === "1").at(-1);
      const old = await decodeDrawing(contents, format, "light");
      const scene = await decodeDrawing(update.content, format, "light");
      return { oldCount: old.elements.length, newCount: scene.elements.length };
    }, { format, contents });
    assert.equal(saved.newCount, saved.oldCount + 1);
    console.log(`${format}: drawing a shape automatically saves the updated image without Ctrl+S.`);

    // A second edit followed immediately by Ctrl+S must still include the latest shape.
    await page.getByTitle(/Rectangle/).click();
    await page.mouse.move(650, 420);
    await page.mouse.down();
    await page.mouse.move(750, 490, { steps: 4 });
    await page.mouse.up();
    await page.evaluate(() => { window.testBridge.saves = []; window.testBridge.documentSaves = []; });
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => window.testBridge.saves.length + window.testBridge.documentSaves.length > 0);
    const explicitSaveCount = await page.evaluate(async (format) => {
      const { decodeDrawing } = await import("/src/fileCodec.ts");
      const update = window.testBridge.updates.filter((item) => item.save === "1").at(-1);
      return (await decodeDrawing(update.content, format, "light")).elements.length;
    }, format);
    assert.equal(explicitSaveCount, saved.oldCount + 2);
    console.log(`${format}: immediate Ctrl+S also saves the latest shape.`);

    // The close guard uses this same bridge request before allowing disposal.
    // Trigger it immediately after an edit, before a debounced export can finish.
    await page.getByTitle(/Rectangle/).click();
    await page.mouse.move(800, 420);
    await page.mouse.down();
    await page.mouse.move(900, 490, { steps: 4 });
    await page.mouse.up();
    const closeSave = await page.evaluate(async (format) => {
      const { decodeDrawing } = await import("/src/fileCodec.ts");
      window.testBridge.saves = [];
      window.testBridge.documentSaves = [];
      await window.excalidrawPlugin.flushAndSave("close");
      const update = window.testBridge.updates.filter((item) => item.save === "1").at(-1);
      return {
        acknowledgement: window.testBridge.saves.at(-1) ?? window.testBridge.documentSaves.at(-1),
        transferId: update.id,
        count: (await decodeDrawing(update.content, format, "light")).elements.length
      };
    }, format);
    assert.ok(["close\n", "close\n" + closeSave.transferId].includes(closeSave.acknowledgement));
    assert.equal(closeSave.count, saved.oldCount + 3);
    console.log(`${format}: immediate close-save acknowledges only after exporting the latest shape.`);
  }

  await testElementLinks(page, drawing);
  await testTheme(page);
  await testLanguage(page);

  const edgeCases = await page.evaluate(async () => {
    const { decodeDrawing, encodeDrawing, bytesToBase64 } = await import("/src/fileCodec.ts");
    const outcomes = [];
    const renamed = [];
    const json = JSON.stringify({ type: "excalidraw", version: 2, elements: [], appState: {}, files: {} });
    for (const format of ["svg", "png"]) {
      const empty = await decodeDrawing("", format, "dark");
      const output = await encodeDrawing(JSON.stringify(empty), format);
      const reopened = await decodeDrawing(output, format, "light");
      outcomes.push(reopened.elements.length);
      const renamedScene = await decodeDrawing(format === "png" ? bytesToBase64(new TextEncoder().encode(json)) : json, format, "light");
      renamed.push((await decodeDrawing(await encodeDrawing(JSON.stringify(renamedScene), format), format, "light")).elements.length);
    }
    let rejected = false;
    try { await decodeDrawing('<svg xmlns="http://www.w3.org/2000/svg"/>', "svg", "light"); }
    catch { rejected = true; }
    const canvas = document.createElement("canvas");
    const ordinaryPng = canvas.toDataURL("image/png").split(",")[1];
    let pngRejected = false;
    try { await decodeDrawing(ordinaryPng, "png", "light"); } catch { pngRejected = true; }
    return { outcomes, renamed, rejected, pngRejected, jsonUnchanged: await encodeDrawing(json, "json") === json };
  });
  assert.deepEqual(edgeCases.outcomes, [0, 0]);
  assert.ok(edgeCases.rejected);
  assert.ok(edgeCases.pngRejected);
  assert.ok(edgeCases.jsonUnchanged);
  assert.deepEqual(edgeCases.renamed, [0, 0]);
  // An empty image or a renamed drawing has no image bytes to reuse yet.
  for (const [index, format] of ["svg", "png"].entries()) {
    for (const renamed of [false, true]) {
      const revision = 30 + index * 2 + Number(renamed);
      const input = !renamed ? "" : format === "png" ? Buffer.from(drawing).toString("base64") : drawing;
      await page.evaluate(({ input, format, revision }) =>
        window.excalidrawPlugin.loadFile(input, "light", revision, format), { input, format, revision });
      await page.waitForTimeout(250);
      const first = await page.evaluate(async () => {
        await window.excalidrawPlugin.flushAndSave("convert");
        return window.testBridge.updates.at(-1);
      });
      assert.equal(first.revision, revision);
      assert.equal(first.save, "1");
      assert.ok(format === "png" ? first.content.startsWith("iVBOR") : first.content.startsWith("<svg"));
      await checkUnchangedSave(first.id);
    }
  }
  await testCanvasRecovery(page, drawing);
  await testPanRendering(page, drawing);
  await testSelectionAttachments(page, drawing);
  assert.deepEqual(errors, []);
  console.log("Empty and renamed drawings round-trip; ordinary images are rejected; JSON is unchanged; no browser errors.");
} catch (error) {
  console.error(await page?.evaluate(() => ({
    saves: window.testBridge.saves,
    dirty: window.testBridge.dirty,
    updates: window.testBridge.updates.map(({ revision, save, content }) => ({ revision, save, length: content.length })),
    alerts: [...document.querySelectorAll('[role="alert"]')].map((element) => element.textContent)
  })));
  await page?.screenshot({ path: "../.local/image-test-failure.png" });
  throw error;
} finally {
  await browser.close();
  await server.close();
}

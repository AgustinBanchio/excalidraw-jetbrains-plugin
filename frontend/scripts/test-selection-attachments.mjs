import assert from "node:assert/strict";

export async function testSelectionAttachments(page, drawing) {
  const shape = JSON.parse(drawing).elements[0];
  const box = (id, x, color) => ({
    ...shape, id, index: null, x, y: 240, width: 110, height: 80, backgroundColor: color,
    link: id === "other" ? "project:/private.md" : "project:/src/My%20Service.kt", fillStyle: "solid", roughness: 0
  });
  const scene = JSON.stringify({
    type: "excalidraw", version: 2,
    elements: [box("left", 170, "#ff0000"), box("other", 380, "#00ff00"), box("right", 590, "#0000ff")],
    appState: { exportEmbedScene: true, viewBackgroundColor: "#ffffff" }
  });
  await page.reload();
  await page.waitForFunction(() => !!window.excalidrawPlugin);
  await page.evaluate(data => window.excalidrawPlugin.loadFile(data, "light", 115), scene);
  await page.waitForTimeout(400);
  const menu = page.locator(".context-menu");
  const attach = page.getByTestId("attachSelection");
  const rightClick = async (x, y) => {
    await page.mouse.click(x, y, { button: "right" });
    await menu.waitFor({ timeout: 2500 });
  };
  await rightClick(225, 280);
  assert.equal(await attach.count(), 0, "No provider");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    window.packets = [];
    window.intellijExcalidraw.attachSelection = packet => window.packets.push(packet);
  });
  await rightClick(780, 440);
  assert.equal(await attach.count(), 0, "No canvas export");
  await page.keyboard.press("Escape");
  await page.mouse.click(225, 280);
  await page.keyboard.down("Shift");
  await page.mouse.click(645, 280);
  await page.keyboard.up("Shift");
  await rightClick(225, 280);
  await attach.click({ timeout: 3000 });
  await page.waitForFunction(() => window.packets.length > 0 &&
    window.packets.length === Number(window.packets[0].split("\n")[3]), null, { timeout: 4000 });
  const packets = await page.evaluate(() => window.packets);
  const data = packets.map((p, index) => {
    const [revision, id, number, length, chunk] = p.split("\n");
    assert.equal(revision, "115");
    assert.equal(id, packets[0].split("\n")[1]);
    assert.equal(Number(number), index);
    assert.equal(Number(length), packets.length);
    return chunk;
  }).join("");
  const payload = Buffer.from(data, "base64").toString("utf8");
  const graph = JSON.parse(payload.split("\n")[0]);
  const markdown = payload.slice(payload.indexOf("\n") + 1);
  assert.deepEqual(graph.elements.map(e => e.id), ["E1", "E2"]);
  assert.ok(markdown.includes("# Excalidraw selection") && markdown.includes("src/My Service.kt"));
  assert.ok(!payload.includes("private.md") && !payload.includes("data:image/"));
  // The text path must not render a PNG. A visual consumer requests it explicitly.
  await page.evaluate(async () => {
    const id = window.packets[0].split("\n")[1];
    window.packets = [];
    await window.excalidrawPlugin.renderSelection(id);
  });
  await page.waitForFunction(() => window.packets.length > 0 &&
    window.packets.length === Number(window.packets[0].split("\n")[3]), null, { timeout: 4000 });
  const image = await page.evaluate(() => window.packets);
  assert.ok(image.every(p => p.startsWith("png:115\n")));
  const bytes = Buffer.from(image.map(p => p.split("\n")[4]).join(""), "base64");
  assert.equal(bytes.toString("ascii", 1, 4), "PNG");
  for (let k = 8; k < bytes.length; k += 12 + bytes.readUInt32BE(k)) {
    assert.ok(!["tEXt", "zTXt", "iTXt", "eXIf"].includes(bytes.toString("ascii", k + 4, k + 8)));
  }
  const pixels = await page.evaluate(async data => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    return [0.12, 0.5, 0.88].map(ratio =>
      [...ctx.getImageData(image.width * ratio, image.height / 2, 1, 1).data]);
  }, bytes.toString("base64"));
  assert.deepEqual(pixels, [[255, 0, 0, 255], [255, 255, 255, 255], [0, 0, 255, 255]]);
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(() => window.testBridge.updates.length), 0);
  // Marquee + right click on a project link must not follow it. Releasing
  // the snapshot simulates closing the native chooser without attaching.
  await page.evaluate(() => {
    window.excalidrawPlugin.releaseSelection(window.packets[0].split("\n")[1]);
    window.packets = [];
    window.followed = [];
    window.intellijExcalidraw.openProjectFile = path => window.followed.push(path);
    window.excalidrawPlugin.dropFiles(["docs/notes.md"], 410, 450);
  });
  await page.waitForFunction(() => window.testBridge.updates.some(update =>
    update.content.includes("project:/docs/notes.md")), null, { timeout: 3000 });
  await page.mouse.move(380, 425);
  await page.mouse.down();
  await page.mouse.move(620, 510, { steps: 10 });
  await page.mouse.up();
  await rightClick(440, 460);
  await attach.click({ timeout: 3000 });
  await page.waitForFunction(() => window.packets.length > 0, null, { timeout: 3000 });
  const md = await page.evaluate(() => {
    window.excalidrawPlugin.releaseSelection(window.packets[0].split("\n")[1]);
    return window.packets[0].split("\n")[4];
  });
  assert.match(Buffer.from(md, "base64").toString("utf8").split("\n").slice(1).join("\n"), /docs\/notes.md/);
  assert.deepEqual(await page.evaluate(() => window.followed), []);
  await page.keyboard.down("ControlOrMeta");
  await page.mouse.click(440, 460);
  await page.keyboard.up("ControlOrMeta");
  assert.deepEqual(await page.evaluate(() => window.followed), ["docs/notes.md"]);

  // A missing image is still a valid text attachment. Its optional raster fails explicitly.
  await page.evaluate(async shape => {
    window.packets = [];
    const missing = { ...shape, id: "missing", x: 235, y: 180, width: 140, height: 100,
      type: "image", fileId: "absent", status: "saved", scale: [1, 1], crop: null, roundness: null };
    await window.excalidrawPlugin.loadFile(JSON.stringify({
      type: "excalidraw", version: 2, elements: [missing], files: {}
    }), "light", 116);
  }, shape);
  await page.waitForTimeout(300);
  await rightClick(300, 240);
  await attach.click({ timeout: 3000 });
  await page.waitForFunction(() => window.packets.length > 0, null, { timeout: 3000 });
  const failure = await page.evaluate(async () => {
    const id = window.packets[0].split("\n")[1];
    window.excalidrawPlugin.renderSelection(id);
    return id;
  });
  await page.waitForFunction(id => window.packets.includes("failed:" + id), failure, { timeout: 3000 });
  await page.evaluate(id => window.excalidrawPlugin.releaseSelection(id), failure);
  console.log("Project links still open exactly once after cancel. Missing images fail only on raster request.");
  console.log("Only selected elements appear in Markdown, JSON and the on-demand PNG. No editable metadata or document updates.");
}

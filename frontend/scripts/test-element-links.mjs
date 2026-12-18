import assert from "node:assert/strict";

export async function testElementLinks(page, drawing) {
  const scene = JSON.parse(drawing);
  const editorUrl = page.url();
  const external = "https://example.org/docs?element=target";
  await page.evaluate(() => {
    window.testBridge.external = [];
    window.intellijExcalidraw.openExternalLink = url => window.testBridge.external.push(url);
  });
  const box = (id, x, color, groupIds = []) => ({
    ...scene.elements[0], id, x, y: 300, width: 100, height: 80, index: null,
    fillStyle: "solid", backgroundColor: color, groupIds
  });
  const updates = await page.evaluate(() => window.testBridge.updates.length);
  const load = async (link, revision) => {
    const elements = [
      { ...box("source-" + revision, 300, "#ff00" + revision.toString(16).padStart(2, "0")), link },
      box("target", 4000, "#00ff00"),
      box("left", 6000, "#00ff00", ["group"]),
      box("right", 6400, "#0000ff", ["group"])
    ];
    const contents = JSON.stringify({ ...scene, elements });
    await page.evaluate(({ contents, revision }) =>
      window.excalidrawPlugin.loadFile(contents, "light", revision), { contents, revision });
    // Each scene has its own source color so a previous frame cannot satisfy this check.
    await page.waitForFunction(revision => {
      const canvas = document.querySelector("canvas.excalidraw__canvas.static");
      const pixel = canvas.getContext("2d").getImageData(350 * devicePixelRatio, 340 * devicePixelRatio, 1, 1).data;
      return pixel[0] === 255 && pixel[1] === 0 && pixel[2] === revision;
    }, revision, { timeout: 3000 });
  };
  const clickIcon = () => page.mouse.click(408, 292);
  const clickPopup = async () => {
    await page.mouse.click(350, 340);
    await page.mouse.move(355, 340);
    await page.locator(".excalidraw-hyperlinkContainer-link").click({ timeout: 3000 });
  };
  // Check the rendered destination without reaching into React's component tree.
  const waitForTarget = offsets => page.waitForFunction(points => {
    const canvas = document.querySelector("canvas.excalidraw__canvas.static");
    const ctx = canvas.getContext("2d");
    return points.every(([offset, channel]) => {
      const x = canvas.width / 2 + offset * devicePixelRatio;
      const pixel = ctx.getImageData(x, canvas.height / 2, 1, 1).data;
      return pixel[channel] === 255 && pixel[0] === 0;
    });
  }, offsets, { timeout: 3000 });

  await load(new URL("?element=target", editorUrl).href, 40);
  await clickIcon();
  await waitForTarget([[0, 1]]);
  await load(new URL("?element=group", editorUrl).href, 41);
  await clickPopup();
  await waitForTarget([[-200, 1], [200, 2]]);
  await load("?element=target", 42);
  await clickIcon();
  await waitForTarget([[0, 1]]);
  await load(new URL("?element=missing", editorUrl).href, 43);
  await clickIcon();
  await page.getByText("Linked object wasn't found on canvas.").waitFor({ timeout: 3000 });
  assert.equal(page.url(), editorUrl);
  assert.deepEqual(await page.evaluate(() => window.testBridge.external), []);

  await load(external, 44);
  await clickIcon();
  await clickPopup();
  assert.deepEqual(await page.evaluate(() => window.testBridge.external), [external, external]);
  assert.equal(await page.evaluate(() => window.testBridge.updates.length), updates);
  console.log("Object and group links navigate on the canvas. External links open in the browser.");

  await page.evaluate(() => {
    window.testBridge.projects = [];
    window.intellijExcalidraw.openProjectFile = path => window.testBridge.projects.push(path);
  });
  const link = "project:/docs/intro%20%231.md";
  await load(link, 45);
  await clickIcon();
  await clickPopup();
  assert.deepEqual(await page.evaluate(() => window.testBridge.projects), ["docs/intro #1.md", "docs/intro #1.md"]);
  assert.deepEqual(await page.evaluate(() => window.testBridge.external), [external, external]);
  assert.equal(page.url(), editorUrl);
  assert.equal(await page.evaluate(() => window.testBridge.updates.length), updates);

  // Closing a tab during the initial render must not drop a pending rename.
  const result = await page.evaluate(async ({ scene, link }) => {
    const editor = window.excalidrawPlugin;
    const input = { ...scene, metadata: { keep: 42 }, elements: [{ ...scene.elements[0], link }] };
    const loading = editor.loadFile(JSON.stringify(input), "light", 46);
    editor.moveProjectLinks([[link, "project:/docs/updated.md", false]]);
    const save = editor.flushAndSave("close-after-rename");
    await Promise.all([loading, save]);
    return JSON.parse(window.testBridge.updates.at(-1).content);
  }, { scene, link });
  assert.equal(result.elements[0].link, "project:/docs/updated.md");
  assert.deepEqual(result.metadata, { keep: 42 });
  console.log("Project links use the IDE bridge. Closing during load preserves a pending rename and metadata.");

  await load(null, 47);
  await page.waitForTimeout(200);
  const snapshot = () => page.evaluate(async () => {
    await window.excalidrawPlugin.flushAndSave("drop-check");
    return JSON.parse(window.testBridge.updates.at(-1).content).elements;
  });
  await page.evaluate(() => window.excalidrawPlugin.dropFiles(["code/A.kt"], 350, 340));
  const dropped = await snapshot();
  const caption = dropped.find(element => element.link === "project:/code/A.kt");
  assert.equal(caption.containerId, "source-47");
  assert.equal(caption.originalText, "A.kt");
  await page.getByTestId("button-undo").click();
  const reverted = await snapshot();
  assert.ok(reverted.every(element => !element.link));
  assert.ok(!reverted.find(element => element.id === "source-47").boundElements?.length);
  console.log("One undo removes the dropped project file and its binding.");

  await page.evaluate(() => {
    window.testBridge.projects = [];
    window.excalidrawPlugin.dropFiles(["code/A.kt"], 350, 340);
    window.excalidrawPlugin.dropFiles(["docs/notes.md"], 600, 350);
  });
  const labels = (await snapshot()).filter(element => element.link?.startsWith("project:/"));
  assert.equal(labels.length, 2);
  const opened = () => page.evaluate(() => window.testBridge.projects);
  const expected = [];
  for (const label of labels) {
    const x = label.x + label.width / 2;
    const y = label.y + label.height / 2;
    await page.mouse.click(x, y);
    assert.deepEqual(await opened(), expected, "A plain click must leave the drawing active");
    await page.mouse.dblclick(x, y);
    const input = page.locator(".excalidraw-textEditorContainer textarea");
    await input.waitFor({ timeout: 3000 });
    assert.equal(await input.inputValue(), label.originalText);
    await page.keyboard.press("Escape");
    await input.waitFor({ state: "detached", timeout: 3000 });
    assert.deepEqual(await opened(), expected, "Editing a label must not open its file");

    await page.keyboard.down("ControlOrMeta");
    await page.mouse.click(x, y);
    await page.keyboard.up("ControlOrMeta");
    expected.push(label.link.slice("project:/".length));
    assert.deepEqual(await opened(), expected);
  }
  // View mode handles a click on the link itself, without a modifier.
  const standalone = labels.find(element => !element.containerId);
  await page.mouse.click(550, 500);
  await page.keyboard.press("Alt+r");
  await page.mouse.click(standalone.x + standalone.width / 2, standalone.y + standalone.height / 2);
  assert.deepEqual(await opened(), [...expected, "docs/notes.md"]);
  await page.keyboard.press("Alt+r");
  console.log("Plain clicks allow label editing. Ctrl/Cmd+click opens a project file once.");
}

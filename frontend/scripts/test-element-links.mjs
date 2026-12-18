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
}

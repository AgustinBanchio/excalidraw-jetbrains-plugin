import assert from "node:assert/strict";

export async function testTheme(page) {
  const shape = {
    id: "target", type: "rectangle", x: 400, y: 200, width: 200, height: 200, angle: 0,
    strokeColor: "#1e1e1e", backgroundColor: "#a5d8ff", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid",
    roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1,
    isDeleted: false, boundElements: null, updated: 1, link: null, locked: false
  };
  const drawing = JSON.stringify({
    type: "excalidraw", version: 2, source: "test", elements: [shape],
    appState: { scrollX: 0, scrollY: 0, zoom: { value: 1 } }, files: {}
  });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(contents => window.excalidrawPlugin.loadFile(contents, "dark", 50), drawing);
  await page.waitForTimeout(250);
  const isDark = () => page.evaluate(() => !!document.querySelector(".excalidraw.theme--dark"));
  const waitForDark = expected => page.waitForFunction(
    dark => !!document.querySelector(".excalidraw.theme--dark") === dark, expected, { timeout: 3000 }
  );
  assert.equal(await isDark(), true);

  await page.mouse.click(500, 300);
  await page.mouse.click(500, 300, { button: "right" });
  await page.getByText("Copy link to object").click();
  await page.locator(".Toast").waitFor({ timeout: 3000 });
  assert.equal(await isDark(), true, "Copying an object link must keep the dark theme");

  const toggle = () => page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {
    key: "D", keyCode: 68, altKey: true, shiftKey: true, bubbles: true, cancelable: true
  })));
  await toggle();
  await waitForDark(false);
  await toggle();
  await waitForDark(true);
  console.log("Copying an object link keeps the theme, and Shift+Alt+D toggles it without a key code.");
}

import assert from "node:assert/strict";

export async function testCanvasRecovery(page, drawing) {
  const scene = JSON.parse(drawing);
  Object.assign(scene.elements[0], { x: 240, y: 180, backgroundColor: "#aa3311" });
  await page.evaluate(data => window.excalidrawPlugin.loadFile(data, "light", 85), JSON.stringify(scene));
  await page.waitForFunction(() => {
    const canvas = document.querySelector("canvas.excalidraw__canvas.static");
    return canvas?.getContext("2d").getImageData(300 * devicePixelRatio, 250 * devicePixelRatio, 1, 1).data[0] === 170;
  });

  await page.mouse.click(310, 255);
  await page.waitForTimeout(300);
  const result = await page.evaluate(async () => {
    const plugin = window.excalidrawPlugin;
    const layers = ["static", "interactive"].map(type =>
      document.querySelector("canvas.excalidraw__canvas." + type));
    const color = () => Array.from(layers[0].getContext("2d")
      .getImageData(300 * devicePixelRatio, 250 * devicePixelRatio, 1, 1).data);
    const ink = () => layers.map(layer => {
      const data = layer.getContext("2d").getImageData(0, 0, layer.width, layer.height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] && data[i] < 240) count++;
      return count;
    });
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    const staticContext = layers[0].getContext("2d");
    const draw = staticContext.drawImage;
    let lastImage;
    staticContext.drawImage = function (source, ...args) {
      if (source instanceof HTMLCanvasElement) lastImage = source;
      return draw.call(this, source, ...args);
    };
    const before = ink();
    const counts = [];
    for (const indices of [[0], [1], [0, 1]]) {
      for (const index of indices) {
        layers[index].getContext("2d").reset();
        layers[index].dispatchEvent(new Event("contextrestored"));
      }
      const deadline = performance.now() + 2000;
      let current;
      do {
        await pause(40);
        current = ink();
      } while (current.some(value => !value) && performance.now() < deadline);
      counts.push(current);
    }

    // Reject a new offscreen raster on the next zoom. The currently drawn
    // rectangle must still be visible, and the next replacement must succeed.
    const proto = CanvasRenderingContext2D.prototype;
    const original = proto.isContextLost;
    const create = document.createElement;
    const fresh = new WeakSet();
    const originalImage = lastImage;
    let reused, rejected = 0;
    let fallback;
    try {
      document.createElement = function (...args) {
        const node = create.apply(this, args);
        if (node instanceof HTMLCanvasElement) fresh.add(node);
        return node;
      };
      proto.isContextLost = function () {
        if (!this.canvas.isConnected && fresh.has(this.canvas)) {
          this.reset();
          rejected++;
          return true;
        }
        return original.call(this);
      };
      plugin.beginMagnification(300, 250);
      plugin.magnify(1.3);
      plugin.endMagnification();
      await pause(1200);
      fallback = color();
      reused = originalImage === lastImage && originalImage.width > 0;
      lastImage = null;
    } finally {
      document.createElement = create;
      proto.isContextLost = original;
    }
    plugin.scroll(2, 0, 300, 250, false, 90);
    await pause(240);
    staticContext.drawImage = draw;
    return {
      before, counts, rejected, fallback, reused, final: color(),
      replaced: !!lastImage && lastImage !== originalImage && lastImage.width > 0 && originalImage.width === 0
    };
  });
  assert.ok(result.before.every(count => count > 0));
  for (const counts of result.counts) assert.deepEqual(counts, result.before);
  assert.ok(result.rejected > 0);
  assert.ok(result.reused, "The renderer must draw the existing buffer when allocation fails.");
  assert.ok(result.replaced, "The next paint must replace the buffer and release the old one.");
  assert.deepEqual(result.fallback, [170, 51, 17, 255]);
  assert.deepEqual(result.final, result.fallback);
  console.log("Both canvas layers recover. A failed offscreen replacement keeps the visible shape.");
}

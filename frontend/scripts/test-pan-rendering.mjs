import assert from "node:assert/strict";

export async function testPanRendering(page, drawing) {
  const shape = JSON.parse(drawing).elements[0];
  const box = { ...shape, roughness: 0, index: null, width: 8, height: 8, strokeWidth: 1 };
  const backdrop = Array.from({ length: 840 }, (_, i) => ({
    ...box, id: "box" + i, seed: i + 1, x: 155 + 14 * (i % 30), y: 85 + 15 * Math.floor(i / 30)
  }));
  const edge = { ...box, id: "edge", x: 12, y: 220, width: 46, height: 46 };
  const linked = { ...edge, link: "https://example.org/" };
  const label = "PAYMENT SERVICE 89";
  const arrow = [
    { ...box, id: "arrow", type: "arrow", x: 807, y: 125, width: 0, height: 350,
      points: [[0, 0], [0, 350]], endArrowhead: "arrow", boundElements: [{ id: "label", type: "text" }] },
    { ...box, id: "label", type: "text", x: 687, y: 285, width: 240, height: 30,
      fontSize: 24, fontFamily: 2, lineHeight: 1.25, text: label, originalText: label,
      textAlign: "center", verticalAlign: "middle", containerId: "arrow" }
  ];
  await page.setViewportSize({ width: 868, height: 610 });
  // Start without the active selection from the recovery scenario.
  await page.reload();
  await page.waitForFunction(() => !!window.excalidrawPlugin);
  let revision = 90;
  for (const [name, elements, dx, dy, copy, sx = 0, sy = 0] of [
    ["stroke", [{ ...edge, strokeWidth: 10 }], 59, 0, true],
    ["fractional", [{ ...edge, strokeWidth: 10 }], .2, 0, false, -57.9],
    ["diagonal", [{ ...edge, x: 220, y: 12, strokeWidth: 10 }], 30, .2, false, 0, -57.9],
    ["label", arrow, 54, 0, true],
    ["link", [linked], 62, 0, false],
    ["grid", [], 0, 1, false]
  ]) {
    const data = JSON.stringify({
      type: "excalidraw", version: 2, elements: [...backdrop, ...elements],
      appState: { zoom: { value: 1 }, scrollX: sx, scrollY: name === "grid" ? -19 : sy,
        gridModeEnabled: name === "grid", gridSize: 20, gridStep: 5, viewBackgroundColor: "#ffffff" }
    });
    await page.evaluate(([json, id]) => window.excalidrawPlugin.loadFile(json, "light", id), [data, revision++]);
    await page.waitForTimeout(400);
    const results = await page.evaluate(async ([x, y]) => {
      const canvas = document.querySelector("canvas.excalidraw__canvas.static");
      const ctx = canvas.getContext("2d");
      const read = () => ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const draw = ctx.drawImage;
      const results = [];
      let copied;
      ctx.drawImage = function (source, ...args) {
        if (source === canvas) copied = true;
        return draw.call(this, source, ...args);
      };
      try {
        for (const direction of [1, -1]) {
          copied = false;
          const before = read();
          window.excalidrawPlugin.scroll(x * direction, y * direction, 430, 330, false, 99 + direction);
          const moving = read();
          await new Promise(resolve => setTimeout(resolve, 300));
          const settled = read();
          canvas.dispatchEvent(new Event("contextrestored"));
          await new Promise(resolve => setTimeout(resolve, 200));
          const reference = read();
          const differs = data => data.some((value, i) => Math.abs(value - reference[i]) > 2);
          results.push({ copied, moved: differs(before), stale: differs(moving), settled: differs(settled) });
        }
      } finally {
        ctx.drawImage = draw;
      }
      return results;
    }, [dx, dy]);
    for (const result of results) {
      assert.deepEqual(result, { copied: copy, moved: true, stale: false, settled: false }, name);
    }
  }
  console.log("Panning preserves arrow labels, link icons, strokes and the grid in both directions.");
}

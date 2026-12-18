import { afterEach, describe, expect, it, vi } from "vitest";
import { elementRasters, watchSceneCanvases } from "./elementRasters";

class Surface extends EventTarget {
  width = 50;
  height = 50;
  lost = false;
  getContext() { return { isContextLost: () => this.lost }; }
  matches() { return true; }
}
const canvas = () => new Surface() as unknown as HTMLCanvasElement;
const raster = () => ({ canvas: canvas(), boundTextCanvas: canvas() });

afterEach(() => vi.unstubAllGlobals());

describe("element rasters", () => {
  it("releases both previous surfaces only after a working replacement", () => {
    const element = {};
    const previous = raster();
    const next = raster();
    elementRasters.commitRaster(element, previous);
    expect(elementRasters.commitRaster(element, next)).toBe(next);
    expect(elementRasters.get(element)).toBe(next);
    expect([previous.canvas.width, previous.boundTextCanvas.width]).toEqual([0, 0]);
    expect([next.canvas.width, next.boundTextCanvas.width]).toEqual([50, 50]);
  });

  it.each(["canvas", "boundTextCanvas"] as const)("returns a usable previous entry when %s is lost", (field) => {
    const element = {};
    const previous = raster();
    const next = raster();
    Object.assign(next[field], { lost: true });
    expect(elementRasters.commitRaster(element, next)).toBeNull();
    elementRasters.commitRaster(element, previous);
    const failed = raster();
    Object.assign(failed[field], { lost: true });
    expect(elementRasters.commitRaster(element, failed)).toBe(previous);
    expect(elementRasters.get(element)).toBe(previous);
    expect(previous.canvas.width).toBe(50);
    const good = raster();
    expect(elementRasters.commitRaster(element, good)).toBe(good);
    expect(previous.canvas.width).toBe(0);
    good[field].dispatchEvent(new Event("contextlost"));
    expect(elementRasters.get(element)).toBeUndefined();
  });

  it("allows an unlabelled element to omit its auxiliary canvas", () => {
    const element = {};
    const previous = { canvas: canvas(), boundTextCanvas: null };
    expect(elementRasters.commitRaster(element, previous)).toBe(previous);
    expect(elementRasters.get(element)).toBe(previous);
    elementRasters.invalidate([element]);
    expect(previous.canvas.width).toBe(0);
  });

  it("does not clear shared pixels or invalidate a different drawing", () => {
    const [a, b] = [{}, {}];
    const old = raster();
    const other = raster();
    elementRasters.commitRaster(a, old);
    elementRasters.commitRaster(b, other);
    elementRasters.commitRaster(a, { ...old, boundTextCanvas: canvas() });
    expect(old.canvas.width).toBe(50);
    elementRasters.invalidate([a]);
    expect(old.canvas.width).toBe(0);
    expect(elementRasters.get(b)).toBe(other);
  });

  it("groups layer restorations and cancels work on unmount", () => {
    const root = canvas();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("HTMLCanvasElement", Surface);
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => frames.push(fn));
    const cancel = vi.fn();
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const editor = {
      excalidrawContainerRef: { current: root },
      scene: { getElementsIncludingDeleted: () => [] },
      triggerRender: vi.fn()
    };
    const stop = watchSceneCanvases(editor);
    const restore = () => root.dispatchEvent(new Event("contextrestored"));
    restore();
    restore();
    expect(frames).toHaveLength(1);
    frames[0](0);
    expect(editor.triggerRender).toHaveBeenCalledWith(true);
    restore();
    stop();
    expect(cancel).toHaveBeenCalledWith(2);
    restore();
    expect(frames).toHaveLength(2);
  });
});

// In Excalidraw 0.18.1 each cached element owns its drawing and label canvases.
// Large zoom changes replace thousands of them before GC can release their surfaces.
type Raster = { canvas: HTMLCanvasElement; boundTextCanvas: HTMLCanvasElement | null };

function release(raster: Raster | undefined, replacement?: Raster) {
  if (!raster) return;
  for (const canvas of [raster.canvas, raster.boundTextCanvas]) {
    if (canvas && canvas !== replacement?.canvas && canvas !== replacement?.boundTextCanvas) {
      canvas.width = 0;
    }
  }
}

const lost = new WeakSet<EventTarget>();
function markLost(event: Event) {
  if (event.target) lost.add(event.target);
}

function usable(canvas: HTMLCanvasElement) {
  return !lost.has(canvas) && !!canvas.width && !!canvas.height &&
    canvas.getContext("2d")?.isContextLost() === false;
}

class RasterCache extends WeakMap<object, Raster> {
  override get(element: object) {
    const cached = super.get(element);
    if (cached && (lost.has(cached.canvas) || (cached.boundTextCanvas && lost.has(cached.boundTextCanvas)))) {
      this.delete(element);
      release(cached);
      return undefined;
    }
    return cached;
  }

  // Return the buffer to draw in this frame, even when allocation failed.
  commitRaster(element: object, next: Raster) {
    const old = this.get(element);
    if (!usable(next.canvas) || (next.boundTextCanvas && !usable(next.boundTextCanvas))) {
      release(next, old);
      if (old && usable(old.canvas) && (!next.boundTextCanvas ||
          (old.boundTextCanvas && usable(old.boundTextCanvas)))) return old;
      this.delete(element);
      release(old);
      return null;
    }
    next.canvas.addEventListener("contextlost", markLost, { once: true });
    next.boundTextCanvas?.addEventListener("contextlost", markLost, { once: true });
    super.set(element, next);
    release(old, next);
    return next;
  }

  invalidate(elements: readonly object[]) {
    for (const element of elements) {
      const entry = this.get(element);
      if (this.delete(element)) release(entry);
    }
  }
}

export const elementRasters = new RasterCache();

type Editor = {
  excalidrawContainerRef: { current: HTMLElement | null };
  scene: { getElementsIncludingDeleted(): readonly object[] };
  triggerRender(force: boolean): void;
};

export function watchSceneCanvases(editor: Editor) {
  const root = editor.excalidrawContainerRef.current;
  let frame: number | undefined;
  const restore = (event: Event) => {
    if (!(event.target instanceof HTMLCanvasElement) ||
        !event.target.matches("canvas.excalidraw__canvas") || frame !== undefined) return;

    frame = requestAnimationFrame(() => {
      frame = undefined;
      elementRasters.invalidate(editor.scene.getElementsIncludingDeleted());
      editor.triggerRender(true);
    });
  };
  root?.addEventListener("contextrestored", restore, true);
  return () => {
    root?.removeEventListener("contextrestored", restore, true);
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}

import type { StaticSceneRenderConfig as Scene } from "@excalidraw/excalidraw/scene/types";

type Paint = (scene: Scene, throttle?: boolean) => void;
type InView = (element: Scene["visibleElements"][number], width: number, height: number,
  state: Scene["appState"], elements: Scene["elementsMap"]) => boolean;
type Element = Scene["visibleElements"][number];
type Frame = {
  state: Scene["appState"];
  scale: number;
  nonce: number;
  decorations: Element[];
  padding: number;
  visible: Scene["visibleElements"];
  reset?: number;
};

const MIN_VISIBLE_ELEMENTS = 800;
const SETTLE_MS = 140;

// A link icon and an attached label can extend past the bounds used by
// viewport culling. Include the whole decoration when painting clipped bands.
function hasDecoration(element: Element) {
  return !!element.link || element.boundElements?.some(binding => binding.type === "text");
}

// Mirror the backing-store padding in Excalidraw 0.18.1. Allow for
// rotation, antialiasing and the previously displayed (rounded) view.
function coverage(elements: Scene["visibleElements"], zoom: number, scale: number) {
  let padding = 20;
  const decorations: Element[] = [];
  for (const element of elements) {
    if (hasDecoration(element)) decorations.push(element);
    if (element.type === "freedraw") padding = Math.max(padding, element.strokeWidth * 12);
    if (element.type === "text") padding = Math.max(padding, element.fontSize / 2);
  }
  return { decorations, padding: Math.ceil(padding * zoom * Math.SQRT2 + 2 * scale) };
}

function sameDecorations(previous: Element[], current: Element[]) {
  return previous.length === current.length && previous.every((item, index) => item === current[index]);
}

const frames = new WeakMap<HTMLCanvasElement, Frame>();
const watched = new WeakSet<HTMLCanvasElement>();
let panning = false;

// Only native scroll updates are eligible. React state, interaction overlays
// and the acknowledgement to the IDE still follow the real viewport.
export function withPanRaster(draw: () => void) {
  const saved = panning;
  panning = true;
  try { draw(); } finally { panning = saved; }
}

function invalidate(canvas: HTMLCanvasElement) {
  window.clearTimeout(frames.get(canvas)?.reset);
  frames.delete(canvas);
}

export function paintPan(
  paint: Paint, inView: InView, nonce: number, scene: Scene, throttle: boolean
) {
  const { canvas, scale, appState: state, visibleElements, elementsMap } = scene;
  const previous = frames.get(canvas);
  invalidate(canvas);
  if (!watched.has(canvas)) {
    watched.add(canvas);
    canvas.addEventListener("contextlost", () => invalidate(canvas));
    canvas.addEventListener("contextrestored", () => invalidate(canvas));
  }
  const ctx = canvas.getContext("2d");
  if (throttle || !ctx || ctx.isContextLost()) return paint(scene, throttle);

  // Dashes start relative to the viewport, so even the copied interior can
  // change when crossing a grid line. Use the reference renderer for grids.
  if (visibleElements.length < MIN_VISIBLE_ELEMENTS || scene.renderConfig.renderGrid ||
      scene.renderConfig.isExporting || state.selectedElementsAreBeingDragged || state.currentHoveredFontFamily ||
      state.croppingElementId || state.pendingImageElementId || state.frameToHighlight ||
      state.openDialog || state.editingGroupId || Object.keys(state.selectedElementIds).length) {
    return paint(scene, false);
  }
  const { decorations, padding } = coverage(visibleElements, state.zoom.value, scale);
  const full = () => {
    paint(scene, false);
    frames.set(canvas, { state, scale, nonce, decorations, padding, visible: visibleElements });
  };
  // If a decorated parent left the viewport, its old icon can survive on
  // the opposite edge. If it entered, its label may reach into the interior.
  if (!panning || !previous || previous.nonce !== nonce || previous.scale !== scale ||
      !sameDecorations(previous.decorations, decorations)) return full();

  const old = previous.state;
  if (state.zoom.value !== old.zoom.value || state.width !== old.width || state.height !== old.height ||
      state.viewModeEnabled !== old.viewModeEnabled || state.theme !== old.theme || state.viewBackgroundColor !== old.viewBackgroundColor ||
      state.gridSize !== old.gridSize || state.gridStep !== old.gridStep ||
      state.shouldCacheIgnoreZoom !== old.shouldCacheIgnoreZoom) return full();

  // Move by whole backing pixels to avoid cumulative blur. Store the position
  // actually painted, so subpixel input accumulates independently of the model.
  const { width, height } = canvas;
  const z = state.zoom.value * scale;
  const dx = Math.round((state.scrollX - old.scrollX) * z);
  const dy = Math.round((state.scrollY - old.scrollY) * z);
  if (Math.abs(dx) >= width / 2 || Math.abs(dy) >= height / 2) return full();

  // A subpixel movement can cross a culling boundary without shifting
  // the backing pixels on that axis, including on a diagonal gesture.
  const roundedAway = (!dx && state.scrollX !== old.scrollX) || (!dy && state.scrollY !== old.scrollY);
  if (roundedAway && (previous.visible.length !== visibleElements.length ||
      previous.visible.some((item, index) => item !== visibleElements[index]))) return full();

  const aligned = { ...state, scrollX: old.scrollX + dx / z, scrollY: old.scrollY + dy / z };
  const frame: Frame = { state: aligned, scale, nonce, decorations, padding, visible: visibleElements };
  const finish = () => {
    frames.set(canvas, frame);
    frame.reset = window.setTimeout(() => {
      if (canvas.isConnected && frames.get(canvas) === frame) full();
    }, SETTLE_MS);
  };
  if (!dx && !dy) return finish();

  // An outgoing stroke may still be visible outside its geometric bounds.
  // Refresh both edges, including any pixels left from the previous frame.
  const pad = Math.max(padding, previous.padding);
  if (!Number.isFinite(pad) || 4 * pad >= Math.min(width, height)) return full();
  const bands: { x: number; y: number; w: number; h: number }[] = [];
  if (dx) {
    bands.push({ x: 0, y: 0, w: pad + Math.max(dx, 0), h: height });
    const w = pad + Math.max(-dx, 0);
    bands.push({ x: width - w, y: 0, w, h: height });
  }
  if (dy) {
    bands.push({ x: 0, y: 0, w: width, h: pad + Math.max(dy, 0) });
    const h = pad + Math.max(-dy, 0);
    bands.push({ x: 0, y: height - h, w: width, h });
  }
  const clips = bands.map(({ x, y, w, h }) => ({
    width: (w + 2 * pad) / scale,
    height: (h + 2 * pad) / scale,
    view: { ...aligned, scrollX: aligned.scrollX - (x - pad) / z, scrollY: aligned.scrollY - (y - pad) / z }
  }));
  const entering = visibleElements.filter(element => {
    if (hasDecoration(element)) return true;
    for (const clip of clips) {
      if (inView(element, clip.width, clip.height, clip.view, elementsMap)) return true;
    }
    return false;
  });

  ctx.save();
  try {
    ctx.resetTransform();
    ctx.globalCompositeOperation = "copy";
    ctx.drawImage(canvas, dx, dy);
    ctx.globalCompositeOperation = "source-over";
    ctx.beginPath();
    for (const band of bands) ctx.rect(band.x, band.y, band.w, band.h);
    ctx.clip();
    paint({ ...scene, appState: aligned, visibleElements: entering }, false);
  } finally {
    ctx.restore();
    ctx.beginPath();
  }
  finish();
}

// Loaded exclusively by the opt-in study build. Never register hooks in the
// application entry point or modify the drawing model to run this experiment.
const MODES = ["full", "simplified", "full-fast-pan", "simplified-fast-pan"];
let mode = "full";
let frame;
let pending;
let armed = false;
let simplify = false;
const history = [];

export const study = {
  get mode() { return mode; },
  setMode(next) {
    if (!MODES.includes(next)) throw new Error("Unknown overview mode");
    if (pending) throw new Error("Wait for the previous view to settle");
    armed = false;
    mode = next;
    history.length = 0;
    return mode;
  },
  begin() { armed = true; },
  reset() { history.length = 0; },
  snapshot() { return { mode, active: !!pending, frames: history.slice() }; }
};
if (typeof window !== "undefined") window.__overviewStudy = study;

function measure(scene, kind, draw, start = performance.now()) {
  const item = {
    kind, start, zoom: scene.appState.zoom.value,
    visible: scene.visibleElements.length, total: 0, text: 0, shapes: 0, skipped: 0, images: 0, copies: 0
  };
  frame = item;
  try {
    draw();
  } finally {
    frame = undefined;
    item.end = performance.now();
    history.push(item);
  }
  return item;
}

export function recordCopy() {
  if (frame) frame.copies++;
}

// paint() uses the existing Canvas renderer. noCopy invalidates the static
// buffer to keep normal and approximate pixels from mixing across modes.
export function studyFrame(scene, pan, paint, noCopy) {
  // Deciding whether to simplify may scan the entire visible scene.
  const start = performance.now();
  const overview = armed;
  armed = false;
  const motion = pan || overview;
  const fast = mode.endsWith("fast-pan");
  const wasSimplified = simplify;
  const prior = pending;
  if (prior) clearTimeout(prior);
  pending = undefined;
  // Do not discard a reusable full-resolution frame when no object can
  // benefit. Once a gesture is simplified, keep that choice until idle.
  simplify = motion && mode.startsWith("simplified") && (wasSimplified ||
    scene.visibleElements.some(el => detail(el, scene.appState.zoom.value) !== "full"));

  if (!fast || wasSimplified !== simplify) noCopy();
  const item = measure(scene, pan ? "pan" : overview ? "overview" : "full", () => paint(fast), start);
  const needsRestore = item.copies || item.shapes || item.text || item.skipped || (motion && prior);
  if (!needsRestore) {
    simplify = false;
    return;
  }
  pending = setTimeout(() => {
    pending = undefined;
    simplify = false;
    if (!scene.canvas.isConnected) return;
    noCopy();
    measure(scene, "restore", () => paint(fast));
  }, 140);
}

// A text's screen height already includes its font metrics. For a stroked
// shape include the painted line, not just its geometric bounding box.
export function detail(element, zoom) {
  const text = element.type === "text";
  if (element.containerId || element.boundElements?.some(binding => binding.type === "text") ||
      (!text && !["rectangle", "ellipse", "diamond"].includes(element.type))) return "full";
  const stroke = text ? 0 : element.strokeWidth;
  const w = (Math.abs(element.width) + stroke) * zoom;
  const h = (Math.abs(element.height) + stroke) * zoom;
  if (Math.max(w, h) < 0.5) return "skip";
  if (Math.min(w, h) > 2) return "full";
  return text ? "text" : "shape";
}

export function tryOverview(element, ctx, state, config) {
  if (!frame || config.isExporting) return false;
  frame.total++;
  if (element.type === "image") frame.images++;
  if (!simplify) return false;
  const kind = detail(element, state.zoom.value);
  if (kind === "full") return false;
  if (kind === "skip") {
    frame.skipped++;
    return true;
  }
  const { width: w, height: h } = element;
  ctx.save();
  try {
    ctx.translate(element.x + state.scrollX + w / 2, element.y + state.scrollY + h / 2);
    ctx.rotate(element.angle);
    ctx.fillStyle = element.strokeColor;
    if (kind === "text") {
      frame.text++;
      ctx.globalAlpha *= 0.5;
      const interval = h * 1.65;
      if (interval > 0) {
        for (let x = -w / 2; x < w / 2; x += interval) {
          ctx.fillRect(x, -h * 0.26, Math.min(interval * 0.78, w / 2 - x), h * 0.52);
        }
      }
    } else {
      frame.shapes++;
      if (element.backgroundColor !== "transparent") ctx.fillStyle = element.backgroundColor;
      ctx.beginPath();
      if (element.type === "ellipse") ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
      else if (element.type === "diamond") {
        ctx.moveTo(0, -h / 2);
        ctx.lineTo(w / 2, 0);
        ctx.lineTo(0, h / 2);
        ctx.lineTo(-w / 2, 0);
      } else ctx.rect(-w / 2, -h / 2, w, h);
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
  return true;
}

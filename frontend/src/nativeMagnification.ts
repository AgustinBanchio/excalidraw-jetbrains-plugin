export type MagnificationAppState = {
  zoom: { value: number };
  scrollX: number;
  scrollY: number;
  offsetLeft: number;
  offsetTop: number;
};

export type NativeMagnificationGesture = {
  initialZoom: number;
  viewportX: number;
  viewportY: number;
};

export type NativeMagnificationUpdate = {
  zoom: { value: number };
  scrollX: number;
  scrollY: number;
};

const MAGNIFICATION_FRAME_INTERVAL_MS = 24;
const MIN_ZOOM_CACHE_IDLE_MS = 300;
const MAX_ZOOM_OUT_IDLE_MS = 1000;
const MAX_PARTIAL_RETURN_IDLE_MS = 600;
const ZOOMED_OUT_LEVEL = 0.5;

export class ZoomCache {
  private initialZoom?: number;
  private idleMs = MIN_ZOOM_CACHE_IDLE_MS;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly restore: () => void) {}

  hold(from: number, to: number) {
    this.cancelRestore();
    this.initialZoom ??= from;
    // Most shapes can be visible here, so a rebuild between two pinches would stall the second one.
    if (to < ZOOMED_OUT_LEVEL) {
      this.idleMs = MAX_ZOOM_OUT_IDLE_MS;
      return;
    }
    // At half scale, three quarters of the viewport are newly exposed. Allow
    // more time for another pinch before rebuilding thousands of cached shapes.
    const newArea = 1 - Math.min(1, to / this.initialZoom) ** 2;
    const maxIdle = to > from ? MAX_PARTIAL_RETURN_IDLE_MS : MAX_ZOOM_OUT_IDLE_MS;
    this.idleMs = Math.round(MIN_ZOOM_CACHE_IDLE_MS + newArea * (maxIdle - MIN_ZOOM_CACHE_IDLE_MS));
  }

  restoreOnIdle() {
    this.cancelRestore();
    if (this.initialZoom === undefined) return;

    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.initialZoom = undefined;
      this.restore();
    }, this.idleMs);
  }

  cancelRestore() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  discard() {
    this.cancelRestore();
    this.initialZoom = undefined;
  }
}

export class NativeMagnificationFrames {
  private frame: number | null = null;
  private pendingScale: number | null = null;
  private lastFrame = -Infinity;

  constructor(private readonly draw: (scale: number) => void) {}

  queue(scale: number) {
    if (!Number.isFinite(scale) || scale <= 0) return;
    this.pendingScale = scale;
    this.frame ??= requestAnimationFrame(this.render);
  }

  cancel(): number | null {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    const scale = this.pendingScale;
    this.pendingScale = null;
    return scale;
  }

  private readonly render = (time: number) => {
    if (time - this.lastFrame < MAGNIFICATION_FRAME_INTERVAL_MS) {
      this.frame = requestAnimationFrame(this.render);
      return;
    }

    this.frame = null;
    const scale = this.pendingScale;
    this.pendingScale = null;
    if (scale === null) return;
    this.lastFrame = time;
    this.draw(scale);
  };
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 30;

function normalizedZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 1_000_000) / 1_000_000));
}

export function nativeMagnificationUpdate(
  appState: MagnificationAppState,
  gesture: NativeMagnificationGesture,
  scale: number
): NativeMagnificationUpdate | null {
  const currentZoom = appState.zoom.value;
  if (
    !Number.isFinite(scale) ||
    scale <= 0 ||
    !Number.isFinite(currentZoom) ||
    currentZoom <= 0 ||
    !Number.isFinite(gesture.initialZoom) ||
    gesture.initialZoom <= 0
  ) {
    return null;
  }

  const nextZoom = normalizedZoom(gesture.initialZoom * scale);
  const appLayerX = gesture.viewportX - appState.offsetLeft;
  const appLayerY = gesture.viewportY - appState.offsetTop;
  const baseScrollX = appState.scrollX + appLayerX - appLayerX / currentZoom;
  const baseScrollY = appState.scrollY + appLayerY - appLayerY / currentZoom;

  return {
    scrollX: baseScrollX - appLayerX + appLayerX / nextZoom,
    scrollY: baseScrollY - appLayerY + appLayerY / nextZoom,
    zoom: { value: nextZoom }
  };
}

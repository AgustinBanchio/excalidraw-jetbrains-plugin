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
const ZOOM_CACHE_IDLE_MS = 1000;

export class ZoomCache {
  private active = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly restore: () => void) {}

  hold() {
    this.cancelRestore();
    this.active = true;
  }

  restoreOnIdle() {
    this.cancelRestore();
    if (!this.active) return;

    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.active = false;
      this.restore();
    }, ZOOM_CACHE_IDLE_MS);
  }

  cancelRestore() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  discard() {
    this.cancelRestore();
    this.active = false;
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

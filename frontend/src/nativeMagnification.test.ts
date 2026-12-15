import { afterEach, describe, expect, it, vi } from "vitest";
import { NativeMagnificationFrames, nativeMagnificationUpdate, type MagnificationAppState, ZoomCache } from "./nativeMagnification";

const appState: MagnificationAppState = {
  zoom: { value: 1 },
  scrollX: 0,
  scrollY: 0,
  offsetLeft: 0,
  offsetTop: 0
};

describe("nativeMagnificationUpdate", () => {
  it("zooms around the native gesture anchor", () => {
    const update = nativeMagnificationUpdate(
      appState,
      { initialZoom: 1, viewportX: 200, viewportY: 100 },
      2
    );

    expect(update).toEqual({
      zoom: { value: 2 },
      scrollX: -100,
      scrollY: -50
    });
  });

  it("preserves the anchor across cumulative gesture updates", () => {
    const first = nativeMagnificationUpdate(
      appState,
      { initialZoom: 1, viewportX: 200, viewportY: 100 },
      1.5
    );
    const second = nativeMagnificationUpdate(
      { ...appState, ...first! },
      { initialZoom: 1, viewportX: 200, viewportY: 100 },
      2
    );

    expect(second).toEqual({
      zoom: { value: 2 },
      scrollX: -100,
      scrollY: -50
    });
  });

  it("uses Excalidraw's zoom bounds", () => {
    expect(
      nativeMagnificationUpdate(appState, { initialZoom: 1, viewportX: 0, viewportY: 0 }, 100)?.zoom.value
    ).toBe(30);
    expect(
      nativeMagnificationUpdate(appState, { initialZoom: 1, viewportX: 0, viewportY: 0 }, 0.001)?.zoom.value
    ).toBe(0.1);
  });

  it("rejects invalid scale values", () => {
    expect(
      nativeMagnificationUpdate(appState, { initialZoom: 1, viewportX: 0, viewportY: 0 }, Number.NaN)
    ).toBeNull();
  });
});

describe("NativeMagnificationFrames", () => {
  afterEach(() => vi.unstubAllGlobals());

  function startGesture() {
    const requestFrame = vi.fn((_callback: FrameRequestCallback) => 0);
    const cancelFrame = vi.fn();
    const draw = vi.fn();
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", cancelFrame);
    return { frames: new NativeMagnificationFrames(draw), draw, requestFrame, cancelFrame };
  }

  it("coalesces updates and draws the latest scale at the next eligible frame", () => {
    const { frames, draw, requestFrame } = startGesture();
    frames.queue(1.2);
    frames.queue(1.5);
    expect(requestFrame).toHaveBeenCalledTimes(1);
    expect(draw).not.toHaveBeenCalled();

    requestFrame.mock.calls[0][0](0);
    expect(draw).toHaveBeenLastCalledWith(1.5);

    frames.queue(0.9);
    requestFrame.mock.calls[1][0](12);
    expect(draw).toHaveBeenCalledTimes(1);
    frames.queue(0.8);
    frames.queue(Number.NaN);
    requestFrame.mock.calls[2][0](25);
    expect(draw.mock.calls).toEqual([[1.5], [0.8]]);
  });

  it("returns the queued scale without drawing it when the gesture is interrupted", () => {
    const { frames, draw, cancelFrame } = startGesture();
    frames.queue(2);

    expect(frames.cancel()).toBe(2);
    expect(frames.cancel()).toBeNull();
    expect(cancelFrame).toHaveBeenCalledWith(0);
    expect(draw).not.toHaveBeenCalled();
  });
});

describe("ZoomCache", () => {
  afterEach(() => vi.useRealTimers());

  it("keeps cached rasters when a pinch begins before wheel zoom has settled", () => {
    vi.useFakeTimers();
    const restore = vi.fn();
    const cache = new ZoomCache(restore);
    cache.hold();
    cache.restoreOnIdle();
    vi.advanceTimersByTime(200);

    cache.cancelRestore();
    vi.advanceTimersByTime(1500);
    expect(restore).not.toHaveBeenCalled();

    cache.restoreOnIdle();
    vi.advanceTimersByTime(1000);
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("restores quality once after the last wheel event following a pinch", () => {
    vi.useFakeTimers();
    const restore = vi.fn();
    const cache = new ZoomCache(restore);
    cache.hold();
    cache.restoreOnIdle();
    vi.advanceTimersByTime(400);

    cache.hold();
    cache.restoreOnIdle();
    vi.advanceTimersByTime(999);
    expect(restore).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("does not run a pending restore after the drawing is discarded", () => {
    vi.useFakeTimers();
    const restore = vi.fn();
    const cache = new ZoomCache(restore);
    cache.hold();
    cache.restoreOnIdle();

    cache.discard();
    cache.restoreOnIdle();
    vi.runAllTimers();
    expect(restore).not.toHaveBeenCalled();
  });
});

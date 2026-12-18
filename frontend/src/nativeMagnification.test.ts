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

  it.each([
    [0.55, 1.375, 300],
    [1.1, 0.55, 825],
    [1.1, 0.605, 788],
    [0.1, 0.5, 300],
    [0.1, 0.49, 1000],
    [0.55, 0.132, 1000]
  ])("restores sharpness after zooming from %s to %s in %i ms", (from, to, delay) => {
    vi.useFakeTimers();
    const restore = vi.fn();
    const cache = new ZoomCache(restore);
    cache.hold(from, to);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(delay - 1);
    expect(restore).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(restore).toHaveBeenCalledOnce();
  });

  it("keeps cached rasters when a pinch begins before wheel zoom has settled", () => {
    vi.useFakeTimers();
    const restore = vi.fn();
    const cache = new ZoomCache(restore);
    cache.hold(1, 1.1);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(200);

    cache.cancelRestore();
    vi.advanceTimersByTime(1500);
    expect(restore).not.toHaveBeenCalled();

    cache.restoreOnIdle();
    vi.advanceTimersByTime(300);
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("restores quality once after the last wheel event following a pinch", () => {
    vi.useFakeTimers();
    const restore = vi.fn();
    const cache = new ZoomCache(restore);
    cache.hold(1, 1.5);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(200);

    cache.hold(1.5, 1.6);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(299);
    expect(restore).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("uses the combined scale of consecutive zoom-out steps", () => {
    vi.useFakeTimers();
    const restore = vi.fn();
    const cache = new ZoomCache(restore);
    cache.hold(1, 0.75);
    cache.hold(0.75, 0.5);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(824);
    expect(restore).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(restore).toHaveBeenCalledOnce();
  });

  it("shortens the wait on a partial reversal while allowing another pinch", () => {
    vi.useFakeTimers();
    const restore = vi.fn();
    const cache = new ZoomCache(restore);
    cache.hold(2, 0.6);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(410);
    expect(restore).not.toHaveBeenCalled();

    cache.hold(0.6, 0.9);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(538);
    expect(restore).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(restore).toHaveBeenCalledOnce();

    cache.hold(0.9, 1.1);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(300);
    expect(restore).toHaveBeenCalledTimes(2);
  });

  it("does not rebuild between three gestures that zoom out and back in", () => {
    vi.useFakeTimers();
    const restore = vi.fn();
    const cache = new ZoomCache(restore);
    cache.hold(0.55, 0.132);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(410);
    cache.hold(0.132, 0.165);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(410);
    cache.hold(0.165, 0.66);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(299);
    expect(restore).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(restore).toHaveBeenCalledOnce();
    vi.runAllTimers();
    expect(restore).toHaveBeenCalledOnce();
  });

  it("does not rebuild between pinches that zoom in on a zoomed-out drawing", () => {
    vi.useFakeTimers();
    const restore = vi.fn();
    const cache = new ZoomCache(restore);
    for (const [from, to] of [[0.1, 0.15], [0.15, 0.225], [0.225, 0.34]]) {
      cache.hold(from, to);
      cache.restoreOnIdle();
      vi.advanceTimersByTime(700);
    }
    expect(restore).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(restore).toHaveBeenCalledOnce();
  });

  it("does not run a pending restore after the drawing is discarded", () => {
    vi.useFakeTimers();
    const restore = vi.fn();
    const cache = new ZoomCache(restore);
    cache.hold(1, 0.25);
    cache.restoreOnIdle();

    cache.discard();
    cache.restoreOnIdle();
    vi.runAllTimers();
    expect(restore).not.toHaveBeenCalled();

    cache.hold(1, 1.2);
    cache.restoreOnIdle();
    vi.advanceTimersByTime(300);
    expect(restore).toHaveBeenCalledOnce();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { acknowledgePan, nativePanUpdate, nativeWheelZoomUpdate } from "./nativeScroll";

const appState = {
  zoom: { value: 2 },
  scrollX: 100,
  scrollY: 200,
  offsetLeft: 10,
  offsetTop: 20
};

describe("nativePanUpdate", () => {
  it("converts viewport deltas into scene scrolling at the current zoom", () => {
    expect(nativePanUpdate(appState, 20, -40)).toEqual({ scrollX: 90, scrollY: 220 });
  });

  it("rejects invalid input", () => {
    expect(nativePanUpdate(appState, Number.NaN, 0)).toBeNull();
    expect(nativePanUpdate({ ...appState, zoom: { value: 0 } }, 1, 1)).toBeNull();
  });
});

describe("acknowledgePan", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("releases fast pans and non-pan input immediately", () => {
    const acknowledge = vi.fn();
    acknowledgePan(0, acknowledge);
    acknowledgePan(4, acknowledge);
    expect(acknowledge).toHaveBeenCalledTimes(2);
  });

  it("allows another dispatch on the next frame after a slow redraw", () => {
    vi.useFakeTimers();
    const request = vi.fn((_callback: FrameRequestCallback) => 7);
    vi.stubGlobal("requestAnimationFrame", request);
    const acknowledge = vi.fn();
    acknowledgePan(16, acknowledge);
    expect(acknowledge).not.toHaveBeenCalled();
    request.mock.calls[0][0](32);
    vi.runAllTimers();
    expect(acknowledge).toHaveBeenCalledOnce();
  });

  it("releases the native scroll queue even if frames stop", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", () => 7);
    const cancel = vi.fn();
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const acknowledge = vi.fn();
    acknowledgePan(32, acknowledge);
    vi.advanceTimersByTime(300);
    expect(cancel).toHaveBeenCalledWith(7);
    expect(acknowledge).toHaveBeenCalledOnce();
  });
});

describe("nativeWheelZoomUpdate", () => {
  it("zooms around the supplied viewport point", () => {
    const update = nativeWheelZoomUpdate(appState, -5, 110, 120);

    expect(update?.zoom.value).toBeGreaterThan(appState.zoom.value);
    expect(update?.scrollX).not.toBe(appState.scrollX);
    expect(update?.scrollY).not.toBe(appState.scrollY);
  });

  it("rejects zero and invalid deltas", () => {
    expect(nativeWheelZoomUpdate(appState, 0, 110, 120)).toBeNull();
    expect(nativeWheelZoomUpdate(appState, Number.NaN, 110, 120)).toBeNull();
  });
});

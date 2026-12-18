import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { detail, recordCopy, study, studyFrame, tryOverview } from "./renderer.mjs";

const label = Object.freeze({
  type: "text", x: 10, y: 20, width: 60, height: 20, angle: 0, strokeColor: "#111"
});
const shape = { ...label, type: "rectangle", strokeWidth: 1 };

function scene() {
  return {
    visibleElements: [label],
    appState: { zoom: { value: 0.1 }, scrollX: 150, scrollY: 1650 },
    canvas: { isConnected: true }
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  study.setMode("simplified-fast-pan");
});
afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

it("uses painted CSS dimensions and skips only when both sides are below half a pixel", () => {
  expect(detail(label, 0.1)).toBe("text");
  expect(detail(label, 0.101)).toBe("full");
  expect(detail(shape, 0.1)).toBe("full");
  expect(detail({ ...shape, height: 19 }, 0.1)).toBe("shape");
  expect(detail({ ...shape, width: 3, height: 4 }, 0.1)).toBe("shape");
  expect(detail({ ...shape, width: 3, height: 3 }, 0.1)).toBe("skip");
});

it("keeps arrow labels, their containers and image data intact", () => {
  for (const type of ["line", "arrow", "frame", "image"]) {
    expect(detail({ ...label, type }, 0.01)).toBe("full");
  }
  expect(detail({ ...label, containerId: "arrow" }, 0.01)).toBe("full");
  expect(detail({ ...shape, boundElements: [{ type: "text" }] }, 0.01)).toBe("full");
});

it("switches quality once per burst, bypasses exports and restores after the last input", () => {
  const view = scene();
  const invalidate = vi.fn();
  const ctx = {
    globalAlpha: 1, save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), rotate: vi.fn(), fillRect: vi.fn()
  };
  const draws = [];
  const paint = fast => {
    expect(fast).toBe(true);
    expect(tryOverview(label, ctx, view.appState, { isExporting: true })).toBe(false);
    draws.push(tryOverview(label, ctx, view.appState, {}));
  };
  study.begin();
  studyFrame(view, false, paint, invalidate);
  expect(() => study.setMode("full")).toThrow(/settle/);
  vi.advanceTimersByTime(120);
  studyFrame(view, true, paint, invalidate);
  vi.advanceTimersByTime(139);
  expect(draws).toEqual([true, true]);
  expect(invalidate).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(draws).toEqual([true, true, false]);
  expect(invalidate).toHaveBeenCalledTimes(2);
  expect(ctx.restore).toHaveBeenCalledTimes(2);
  expect(study.snapshot()).toMatchObject({
    active: false, frames: [
      { kind: "overview", total: 1, text: 1 },
      { kind: "pan", total: 1, text: 1 },
      { kind: "restore", total: 1, text: 0 }
    ]
  });
});

it("does not invalidate a reusable frame when nothing qualifies", () => {
  const view = scene();
  view.appState.zoom.value = 0.55;
  const invalidate = vi.fn();
  const paint = vi.fn(recordCopy);
  studyFrame(view, true, paint, invalidate);
  expect(invalidate).not.toHaveBeenCalled();
  expect(study.snapshot().frames[0].copies).toBe(1);
  view.canvas.isConnected = false;
  vi.advanceTimersByTime(140);
  expect(paint).toHaveBeenCalledTimes(1);
  expect(study.snapshot().active).toBe(false);
});

it("isolates the full-quality control from both optimizations", () => {
  study.setMode("full");
  const view = scene();
  const invalidate = vi.fn();
  studyFrame(view, true, fast => {
    expect(fast).toBe(false);
    expect(tryOverview(label, {}, view.appState, {})).toBe(false);
  }, invalidate);
  expect(invalidate).toHaveBeenCalledOnce();
  expect(study.snapshot().active).toBe(false);
});

it("accounts for scanning the entire scene when nothing qualifies", () => {
  const view = scene();
  view.appState.zoom.value = 0.2;
  const start = performance.now();
  const scan = view.visibleElements.some.bind(view.visibleElements);
  view.visibleElements.some = predicate => {
    vi.advanceTimersByTime(4);
    return scan(predicate);
  };
  studyFrame(view, true, () => {}, () => {});
  expect(study.snapshot().frames[0]).toMatchObject({ start, end: start + 4 });
});

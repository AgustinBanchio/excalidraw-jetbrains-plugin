import { afterEach, describe, expect, it, vi } from "vitest";
import { captureSceneRevision, ScenePersistenceScheduler, type SceneSnapshot } from "./scenePersistence";

const snapshot = (value: string): SceneSnapshot => ({
  elements: [{ id: value, version: 1, versionNonce: 0, isDeleted: false }],
  appState: {},
  files: {}
});

describe("captureSceneRevision", () => {
  it("ignores navigation, selection and changes in editor size", () => {
    const scene = snapshot("box");
    const matches = captureSceneRevision(scene);
    expect(matches({
      ...scene,
      elements: [...scene.elements],
      appState: { scrollX: 123, scrollY: 456, width: 900, selectedElementIds: { box: true } }
    })).toBe(true);
  });

  it("detects in-place edits, replacements, deletions and changes in stacking order", () => {
    const scene = snapshot("box");
    const box = { ...scene.elements[0] };
    const arrow = { ...box, id: "arrow" };
    const elements = [box, arrow];
    const matches = captureSceneRevision({ ...scene, elements });
    expect(matches({ ...scene, elements: [arrow, box] })).toBe(false);
    expect(matches({ ...scene, elements: [{ ...box }, arrow] })).toBe(false);
    expect(matches({ ...scene, elements: [box] })).toBe(false);
    box.versionNonce++;
    expect(matches({ ...scene, elements })).toBe(false);
    box.versionNonce--;
    arrow.isDeleted = true;
    expect(matches({ ...scene, elements })).toBe(false);
  });

  it("includes the exported background and grid settings", () => {
    const scene = snapshot("box");
    const matches = captureSceneRevision(scene);
    expect(matches({ ...scene, appState: { viewBackgroundColor: "#eee" } })).toBe(false);
    expect(matches({ ...scene, appState: { gridModeEnabled: true } })).toBe(false);
  });

  it("detects file edits even if the image element and file map are reused", () => {
    const scene = snapshot("image");
    const file = { version: 1, dataURL: "old" } as SceneSnapshot["files"][string];
    scene.files.image = file;
    const matches = captureSceneRevision(scene);
    expect(matches(scene)).toBe(true);
    expect(matches({ ...scene, files: {} })).toBe(false);
    file.dataURL = "new" as typeof file.dataURL;
    expect(matches(scene)).toBe(false);
  });
});

describe("ScenePersistenceScheduler", () => {
  afterEach(() => vi.useRealTimers());

  it("coalesces rapid scene changes before doing expensive persistence work", () => {
    vi.useFakeTimers();
    const persist = vi.fn();
    const scheduler = new ScenePersistenceScheduler(250, persist);

    scheduler.schedule(snapshot("first"));
    scheduler.schedule(snapshot("latest"));
    vi.advanceTimersByTime(249);

    expect(persist).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(persist).toHaveBeenCalledOnce();
    expect(persist).toHaveBeenCalledWith(snapshot("latest"), false);
  });

  it("flushes the latest scene immediately for explicit saves", () => {
    vi.useFakeTimers();
    const persist = vi.fn();
    const scheduler = new ScenePersistenceScheduler(250, persist);

    scheduler.schedule(snapshot("latest"));

    expect(scheduler.flush(true)).toBe(true);
    expect(persist).toHaveBeenCalledWith(snapshot("latest"), true);

    vi.runAllTimers();
    expect(persist).toHaveBeenCalledOnce();
  });

  it("keeps an edit when a pan replaces its pending snapshot", () => {
    vi.useFakeTimers();
    const scene = snapshot("box");
    const box = { ...scene.elements[0] };
    const current = { ...scene, elements: [box] };
    const matches = captureSceneRevision(current);
    const persist = vi.fn();
    const scheduler = new ScenePersistenceScheduler(250, next => {
      if (!matches(next)) persist(next);
    });
    scheduler.schedule(current);
    vi.advanceTimersByTime(250);
    expect(persist).not.toHaveBeenCalled();
    box.version++;
    scheduler.schedule(current);
    scheduler.schedule({ ...current, appState: { scrollX: 300 } });
    vi.advanceTimersByTime(250);
    expect(persist).toHaveBeenCalledOnce();
  });

  it("can discard pending work when a different document is loaded", () => {
    vi.useFakeTimers();
    const persist = vi.fn();
    const scheduler = new ScenePersistenceScheduler(250, persist);

    scheduler.schedule(snapshot("stale"));
    scheduler.cancel();
    vi.runAllTimers();

    expect(persist).not.toHaveBeenCalled();
  });
});

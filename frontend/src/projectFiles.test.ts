import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExcalidrawImperativeAPI as Editor } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement as Element } from "@excalidraw/excalidraw/element/types";
import { followFile, handleFileClick, insertFiles, updateProjectLabels } from "./projectFiles";

vi.mock("@excalidraw/excalidraw", () => ({
  CaptureUpdateAction: { IMMEDIATELY: "immediate", NEVER: "never" },
  viewportCoordsToSceneCoords: ({ clientX, clientY }: MouseEvent) => ({ x: clientX / 2 - 10, y: clientY / 2 }),
  newElementWith: (element: Element, patch: Partial<Element>) => ({ ...element, ...patch }),
  convertToExcalidrawElements: ([spec]: Element[]) => [{ ...spec, id: "new", width: 90, height: 20 }]
}));

afterEach(() => vi.unstubAllGlobals());

const label = {
  id: "title", type: "text", x: 10, y: 30, width: 50, height: 20, angle: 0,
  text: "Guide", originalText: "Guide", link: "project:/docs/intro.md", containerId: "box"
};
const box = {
  id: "box", type: "rectangle", x: 0, y: 0, width: 100, height: 100, angle: 0,
  boundElements: [{ id: label.id, type: "text" }]
};

function editor(elements: unknown[]) {
  class Canvas {}
  vi.stubGlobal("HTMLCanvasElement", Canvas);
  vi.stubGlobal("document", { elementFromPoint: () => new Canvas() });
  return {
    getSceneElements: () => elements,
    getSceneElementsIncludingDeleted: () => elements,
    getAppState: () => ({}),
    updateScene: vi.fn(),
    setToast: vi.fn(),
    onPointerUp: vi.fn()
  };
}

describe("project file links", () => {
  it("uses scene coordinates and a single undo step for a drop", () => {
    const api = editor([]);
    insertFiles(api as unknown as Editor, ["a/b c.md"], 120, 80);
    expect(api.updateScene).toHaveBeenCalledExactlyOnceWith({
      elements: [expect.objectContaining({ text: "b c.md", x: 50, y: 40, link: "project:/a/b%20c.md" })],
      captureUpdate: "immediate"
    });
  });

  it("keeps an existing caption and its binding when dropping on its text", () => {
    const api = editor([box, { ...label, link: null }]);
    insertFiles(api as unknown as Editor, ["docs/intro.md"], 80, 80);
    expect(api.updateScene.mock.calls[0][0].elements).toEqual([box, expect.objectContaining(label)]);
  });

  it("leaves an existing link and locked shape untouched", () => {
    for (const scene of [[box, label], [{ ...box, locked: true }]]) {
      const api = editor(scene);
      insertFiles(api as unknown as Editor, ["other.kt"], 80, 80);
      expect(api.updateScene).not.toHaveBeenCalled();
      expect(api.setToast).toHaveBeenCalledOnce();
    }
  });

  it.each(["ctrlKey", "metaKey"])("opens the caption only on a %s click", modifier => {
    const api = editor([box, label]);
    const openProjectFile = vi.fn();
    vi.stubGlobal("window", { intellijExcalidraw: { openProjectFile } });
    handleFileClick(api as unknown as Editor);
    const up = api.onPointerUp.mock.calls[0][0];
    const pointer = {
      withCmdOrCtrl: true, hit: { element: box }, origin: { x: 30, y: 40 },
      drag: {}, resize: {}, boxSelection: {}
    };
    const plain = { button: 0, clientX: 80, clientY: 80, metaKey: false, ctrlKey: false };
    const event = { ...plain, [modifier]: true };
    const tool = { type: "selection" };
    up(tool, { ...pointer, withCmdOrCtrl: false }, plain);
    up(tool, { ...pointer, withCmdOrCtrl: false }, event);
    up(tool, pointer, plain);
    up({ type: "rectangle" }, pointer, event);
    up(tool, pointer, { ...event, ctrlKey: true, metaKey: true });
    up(tool, { ...pointer, drag: { hasOccurred: true } }, event);
    up(tool, { ...pointer, resize: { isResizing: true } }, event);
    up(tool, { ...pointer, boxSelection: { hasOccurred: true } }, event);
    up(tool, pointer, { ...event, shiftKey: true });
    up(tool, pointer, { ...event, altKey: true });
    up(tool, pointer, { ...event, button: 2 });
    up(tool, pointer, { ...event, clientY: 10 });
    up(tool, { ...pointer, origin: { x: 5, y: 5 } }, event);
    expect(openProjectFile).not.toHaveBeenCalled();
    up(tool, pointer, event);
    expect(openProjectFile).toHaveBeenCalledExactlyOnceWith("docs/intro.md");
  });

  it("updates the URL without replacing a custom or legacy caption", () => {
    const elements = [{ ...label, customData: { projectFileLabel: true } },
      { ...label, id: "legacy", text: "intro.md", originalText: "intro.md" }] as unknown as Element[];
    const updated = updateProjectLabels(elements, [["project:/docs/intro.md", "project:/guide.md", false]]);
    expect(updated[0]).toEqual({ ...elements[0], customData: { projectFileLabel: false }, link: "project:/guide.md" });
    expect(updated[1]).toEqual({ ...elements[1], link: "project:/guide.md" });
    expect(updateProjectLabels(updated, [["project:/unrelated", "project:/other", true]])).toBe(updated);
  });

  it("does not turn a manual title into a generated name on a later rename", () => {
    const elements = [{ ...label, customData: { projectFileLabel: true } }] as unknown as Element[];
    const first = updateProjectLabels(elements, [["project:/docs/intro.md", "project:/Guide", false]]);
    const second = updateProjectLabels(first, [["project:/Guide", "project:/Readme", false]]);
    expect(second[0]).toMatchObject({ link: "project:/Readme", originalText: "Guide", text: "Guide" });
  });

  it("does not mistake the bounds of a diagonal connector for a text container", () => {
    const api = editor([box, { ...label, link: null }, { ...box, type: "arrow", id: "arrow" }]);
    insertFiles(api as unknown as Editor, ["docs/intro.md"], 80, 80);
    expect(api.updateScene.mock.calls[0][0].elements[1]).toMatchObject(label);
  });

  it("does not navigate on a malformed path", () => {
    const openProjectFile = vi.fn();
    const missingProjectFile = vi.fn();
    vi.stubGlobal("window", { intellijExcalidraw: { openProjectFile }, excalidrawPlugin: { missingProjectFile } });
    followFile("project:/docs/%2E%2E/file");
    expect(openProjectFile).not.toHaveBeenCalled();
    expect(missingProjectFile).toHaveBeenCalledOnce();
  });
});

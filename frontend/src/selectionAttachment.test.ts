import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportToBlob } from "@excalidraw/excalidraw";
import type { ExcalidrawElement as Element } from "@excalidraw/excalidraw/element/types";
import { dimensions, SelectionAttachments } from "./selectionAttachment";
import { describeSelection, selectionElements } from "./selectionText";

vi.mock("@excalidraw/excalidraw", () => ({
  exportToBlob: vi.fn(), getNonDeletedElements: (elements: Element[]) => elements,
  CaptureUpdateAction: { NEVER: "never" }
}));

const el = (id: string, type = "rectangle", attrs = {}) =>
  ({ id, type, groupIds: [], x: 10, y: 30, width: 100, height: 50, angle: 0, ...attrs }) as unknown as Element;
const text = (id: string, containerId: string, value: string) => el(id, "text", { containerId, text: value });
const state = { selectedElementIds: { box: true as const }, viewBackgroundColor: "#ffffff" };
const box = el("box");
const send = vi.fn(), notify = vi.fn();
let revision: number | undefined;
let api: SelectionAttachments;
const action = () => api.menu("element", [], send)[0] as any;

afterEach(() => {
  api.release();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.clearAllMocks();
  revision = 2;
  api = new SelectionAttachments(() => revision, notify);
});

describe("selection attachments", () => {
  it("only offers attachment for elements in a loaded editor with a provider", () => {
    expect(api.menu("canvas", [], send)).toEqual([]);
    expect(api.menu("element", [])).toEqual([]);
    expect(action().name).toBe("attachSelection");
    revision = undefined;
    expect(api.menu("element", [], send)).toEqual([]);
    expect(exportToBlob).not.toHaveBeenCalled();
  });

  it("never exports the document for an empty, deleted or stale selection", () => {
    const item = action();
    item.perform([box], { ...state, selectedElementIds: {} }, null, { files: {} });
    item.perform([{ ...box, isDeleted: true }], state, null, { files: {} });
    revision = 3;
    item.perform([box], state, null, { files: {} });
    expect(send).not.toHaveBeenCalled();
  });

  it("includes actual frame members, bound labels and relative links without opaque data", () => {
    const scene = [
      el("f", "frame", { name: "Заказ" }), el("box", "rectangle", {
        frameId: "f", groupIds: ["privateGroup"], customData: { secret: true }
      }),
      el("txt", "text", { containerId: "box", originalText: "Оплата", link: "project:/src/My%20File.kt" }),
      el("overlap", "text", { text: "NOT SELECTED" }), el("removed", "text", { isDeleted: true, frameId: "f" })
    ];
    const { markdown, json } = describeSelection(selectionElements(scene, { f: true }));
    expect(markdown).toContain("Оплата");
    expect(markdown).toContain("src/My File.kt");
    expect(markdown).toContain("in E1");
    expect(markdown).toContain("G1");
    expect(JSON.parse(json).elements).toHaveLength(3);
    expect(json + markdown).not.toMatch(/secret|NOT SELECTED|privateGroup|removed/);
  });

  it("preserves arrowheads and captions, never guesses unbound or external endpoints", () => {
    const arrow = (extra = {}) => el("a", "arrow", { startBinding: { elementId: "box" },
      endBinding: { elementId: "second" }, endArrowhead: "arrow", ...extra });
    const describe = (extra = {}) =>
      describeSelection([box, el("second"), arrow(extra), text("t", "a", "Оплатить")]).markdown;
    expect(describe()).toContain("E1 → E2");
    expect(describe()).toContain("Оплатить");
    expect(describe({ startArrowhead: "arrow" })).toContain("E1 ↔ E2");
    expect(describe({ startArrowhead: "arrow", endArrowhead: null })).toContain("E1 ← E2");
    expect(describe({ startBinding: null, endBinding: { elementId: "secret" } }))
      .toContain("unbound → outside selection");
    expect(describe({ endArrowhead: "crowfoot_many" })).toContain("E1 — E2 · end crowfoot_many");
    expect(describe({ startArrowhead: "circle", endArrowhead: "triangle" })).toContain("E1 → E2 · start circle");
    expect(describe({ endArrowhead: null })).toContain("E1 — E2");
  });

  it("does not render a PNG until requested, snapshots the selection and only its own files", async () => {
    const image = el("img", "image", { fileId: "picture" });
    vi.stubGlobal("Image", class { async decode() {} });
    const files = { picture: { id: "picture", mimeType: "image/png", dataURL: "data:image/png;base64,abc" }, extra: { id: "private" } };
    action().perform([box, image], { ...state, selectedElementIds: { img: true } }, null, { files });
    expect(exportToBlob).not.toHaveBeenCalled();
    const [revision, id, index, count, data] = send.mock.calls[0][0].split("\n");
    expect([revision, index, count]).toEqual(["2", "0", "1"]);
    expect(atob(data)).toContain("visual content omitted");
    expect(atob(data)).not.toMatch(/private|picture/);
    await api.render("stale", send);
    expect(exportToBlob).not.toHaveBeenCalled();
    const pixels = "x".repeat(24003);
    vi.mocked(exportToBlob).mockResolvedValueOnce(new Blob([pixels], { type: "image/png" }));
    Object.assign(image, { x: 456 });
    send.mockClear();
    await api.render(id, send);
    const args = vi.mocked(exportToBlob).mock.calls[0][0];
    expect(args.elements[0].x).toBe(10);
    expect(Object.keys(args.files!)).toEqual(["picture"]);
    expect(args.appState?.exportEmbedScene).toBe(false);
    const parts = send.mock.calls.map(([packet]) => packet.split("\n"));
    expect(parts.map(p => p[2])).toEqual(["0", "1", "2"]);
    expect(atob(parts.map(p => p[4]).join(""))).toBe(pixels);
    api.release(id);
    await api.render(id, send);
    expect(exportToBlob).toHaveBeenCalledOnce();
  });

  it("reports an invalid image without generating a placeholder PNG", async () => {
    vi.stubGlobal("Image", class { async decode() { throw new Error("Broken"); } });
    const img = el("box", "image", { fileId: "broken" });
    action().perform([img], state, null, { files: { broken: { id: "broken", mimeType: "image/png", dataURL: "data:image/png;base64,!" } } });
    expect(send).toHaveBeenCalledOnce();
    await api.render("1", send);
    expect(send).toHaveBeenLastCalledWith("failed:1");
    expect(exportToBlob).not.toHaveBeenCalled();
  });

  it("rejects a decodable data URL with unsupported file metadata", async () => {
    vi.stubGlobal("Image", class { async decode() {} });
    const img = el("box", "image", { fileId: "asset" });
    const asset = { id: "asset", mimeType: "application/octet-stream", dataURL: "data:image/png;base64,abc" };
    action().perform([img], state, null, { files: { asset } });
    await api.render("1", send);
    expect(send).toHaveBeenLastCalledWith("failed:1");
    expect(exportToBlob).not.toHaveBeenCalled();
  });

  it("recovers after a dropped request and ignores a late release from the old picker", () => {
    vi.useFakeTimers();
    try {
      action().perform([box], state, null, { files: {} });
      expect(action()).toBeUndefined();
      vi.advanceTimersByTime(31000);
      expect(notify).toHaveBeenCalledOnce();
      action().perform([box], state, null, { files: {} });
      api.acknowledge("2");
      api.release("1");
      vi.advanceTimersByTime(31000);
      expect(action()).toBeUndefined();
      api.release("2");
      expect(action().name).toBe("attachSelection");
    } finally {
      vi.useRealTimers();
    }
  });

  it("bounds both wide and tall PNGs independently of display zoom", () => {
    expect(dimensions(100, 50)).toEqual({ width: 200, height: 100, scale: 2 });
    expect(dimensions(8192, 1024)).toEqual({ width: 2048, height: 256, scale: 0.25 });
    expect(dimensions(1, 8192)).toEqual({ width: 1, height: 2048, scale: 0.25 });
  });
});

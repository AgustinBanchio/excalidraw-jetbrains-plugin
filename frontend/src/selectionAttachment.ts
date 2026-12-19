import { CaptureUpdateAction, exportToBlob, getNonDeletedElements } from "@excalidraw/excalidraw";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { bytesToBase64 } from "./fileCodec";
import { describeSelection, selectionElements } from "./selectionText";

type Elements = readonly ExcalidrawElement[];
type State = Pick<AppState, "selectedElementIds" | "viewBackgroundColor">;
type Send = (packet: string) => void;

// Match Excalidraw 0.18.1 IMAGE_MIME_TYPES. Browser decode alone also
// accepts types which the engine would replace with an error placeholder.
const imageTypes = new Set([
  "image/svg+xml", "image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp",
  "image/x-icon", "image/avif", "image/jfif"
]);

// Detect a corrupted chunk before presenting any attachment to the provider.
function checksum(chunk: string) {
  let hash = 0;
  for (let i = 0; i < chunk.length; i++) hash = (Math.imul(hash, 31) + chunk.charCodeAt(i)) | 0;
  return hash;
}

function transfer(send: Send, revision: number, id: string, prefix: string, bytes: Uint8Array) {
  const data = bytesToBase64(bytes);
  const chunkSize = 16000;
  const count = Math.ceil(data.length / chunkSize);
  for (let i = 0; i < count; i++) {
    const part = data.slice(i * chunkSize, (i + 1) * chunkSize);
    send(prefix + [revision, id, i, count, part, checksum(part)].join("\n"));
  }
}

export function dimensions(w: number, h: number) {
  const scale = Math.min(2, 2048 / Math.max(w, h));
  return { width: Math.ceil(w * scale), height: Math.ceil(h * scale), scale };
}

// Keep the selected objects and referenced assets in JCEF while the recipient
// decides whether to request a PNG. Neither discovery nor preview paints an image.
export class SelectionAttachments {
  private snapshot?: { id: string; png: () => Promise<Blob> };
  private nextId = 0;
  private waiting?: ReturnType<typeof setTimeout>;

  constructor(private revision: () => number | undefined, private notify: (message: string) => void) {}

  acknowledge(id: string) {
    if (this.snapshot?.id === id) clearTimeout(this.waiting);
  }

  release(id?: string) {
    if (id !== undefined && this.snapshot?.id !== id) return;
    clearTimeout(this.waiting);
    this.snapshot = undefined;
  }

  private capture(elements: Elements, state: State, files: BinaryFiles, revision: number, send: Send) {
    if (this.snapshot || revision !== this.revision()) return;
    const selected = selectionElements(elements, state.selectedElementIds);
    if (!selected.length) return;
    const { json, markdown } = describeSelection(selected);
    const bytes = new TextEncoder().encode(json + "\n" + markdown);
    if (bytes.length > 8 * 1024 * 1024) {
      this.notify("Selection too large. Select fewer elements.");
      return;
    }
    const copy = structuredClone(selected);
    const assets: BinaryFiles = Object.create(null);
    for (const el of copy) {
      if (el.type === "image" && el.fileId && files[el.fileId]) assets[el.fileId] = { ...files[el.fileId] };
    }
    const viewBackgroundColor = state.viewBackgroundColor;
    const id = String(++this.nextId);
    this.snapshot = { id, png: async () => {
      // Excalidraw can silently substitute a placeholder for an undecodable image.
      const checked = new Set<string>();
      for (const el of copy) {
        if (el.type !== "image") continue;
        const file = el.fileId && assets[el.fileId];
        if (!file || file.id !== el.fileId || !imageTypes.has(file.mimeType) ||
            !file.dataURL?.startsWith("data:" + file.mimeType) ||
            ![";", ","].includes(file.dataURL[5 + file.mimeType.length])) throw new Error("Invalid image");
        if (checked.has(file.id)) continue;
        checked.add(file.id);
        const image = new Image();
        image.src = file.dataURL;
        await image.decode();
      }
      return exportToBlob({
        elements: getNonDeletedElements(copy), files: assets,
        appState: { exportEmbedScene: false, exportBackground: true, viewBackgroundColor },
        exportPadding: 16, mimeType: "image/png", getDimensions: dimensions
      });
    }};
    // A dropped browser message must not leave the menu permanently disabled.
    this.waiting = setTimeout(() => {
      this.release(id);
      this.notify("Selection transfer timed out. Try again.");
    }, 30000);
    transfer(send, revision, id, "", bytes);
  }

  async render(id: string, send?: Send) {
    const snapshot = this.snapshot;
    const revision = this.revision();
    if (!snapshot || snapshot.id !== id || !send || revision === undefined) return;
    try {
      const blob = await snapshot.png();
      if (blob.type !== "image/png" || !blob.size || blob.size > 16 * 1024 * 1024) throw new Error("Invalid PNG size");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (snapshot === this.snapshot && this.revision() === revision) transfer(send, revision, id, "png:", bytes);
    } catch {
      if (snapshot === this.snapshot) send("failed:" + id);
    }
  }

  menu(type: string, items: unknown[], send?: Send) {
    const source = this.revision();
    if (type !== "element" || !send || source === undefined || this.snapshot) return items;
    return [{
      name: "attachSelection",
      label: "Attach to…",
      trackEvent: false,
      predicate: (elements: Elements, state: State) =>
        elements.some(el => !el.isDeleted && state.selectedElementIds[el.id] === true),
      perform: (elements: Elements, state: State, _: unknown, app: { files: BinaryFiles }) => {
        try {
          this.capture(elements, state, app.files, source, send);
        } catch {
          this.release();
          this.notify("Could not export the selection.");
        }
        return { captureUpdate: CaptureUpdateAction.NEVER };
      }
    }, "separator", ...items];
  }
}

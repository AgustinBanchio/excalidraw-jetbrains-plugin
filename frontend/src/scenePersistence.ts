import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";

export type SceneSnapshot = {
  elements: readonly Pick<ExcalidrawElement, "id" | "version" | "versionNonce" | "isDeleted">[];
  appState: Partial<AppState>;
  files: BinaryFiles;
};

// These are the app state fields exported by Excalidraw 0.18.1 in local JSON.
const exportedSettings = ["viewBackgroundColor", "gridSize", "gridStep", "gridModeEnabled"] as const;

// Excalidraw mutates elements in place. Capture their versions before starting
// an async export and compare in drawing order, only when the debounce fires.
export function captureSceneRevision({ elements, appState, files }: SceneSnapshot) {
  const settings = exportedSettings.map(key => appState[key]);
  const revisions = elements.map(element => ({
    element,
    id: element.id,
    version: element.version,
    nonce: element.versionNonce,
    deleted: element.isDeleted
  }));
  const attachments = Object.entries(files).map(([id, file]) => ({ id, data: { ...file } }));

  return (next: SceneSnapshot) => {
    if (revisions.length !== next.elements.length || attachments.length !== Object.keys(next.files).length) {
      return false;
    }
    if (exportedSettings.some((key, index) => settings[index] !== next.appState[key])) return false;

    for (const { id, data } of attachments) {
      const file = next.files[id];
      if (!file || file.id !== data.id || file.version !== data.version || file.dataURL !== data.dataURL ||
          file.mimeType !== data.mimeType || file.created !== data.created || file.lastRetrieved !== data.lastRetrieved) {
        return false;
      }
    }

    return revisions.every((previous, index) => {
      const element = next.elements[index];
      return element === previous.element &&
        element.id === previous.id &&
        element.version === previous.version &&
        element.versionNonce === previous.nonce &&
        element.isDeleted === previous.deleted;
    });
  };
}

export class ScenePersistenceScheduler {
  private pending: SceneSnapshot | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly delayMs: number,
    private readonly persist: (snapshot: SceneSnapshot, saveImmediately: boolean) => void
  ) {}

  schedule(snapshot: SceneSnapshot) {
    this.pending = snapshot;
    this.clearTimer();
    this.timer = setTimeout(() => this.flush(false), this.delayMs);
  }

  flush(saveImmediately: boolean): boolean {
    this.clearTimer();
    const snapshot = this.pending;
    this.pending = null;

    if (!snapshot) {
      return false;
    }

    this.persist(snapshot, saveImmediately);
    return true;
  }

  cancel() {
    this.clearTimer();
    this.pending = null;
  }

  private clearTimer() {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}

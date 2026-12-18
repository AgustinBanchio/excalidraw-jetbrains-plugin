import { restore } from "@excalidraw/excalidraw";

export type Theme = "light" | "dark";

export type Scene = {
  type?: string;
  version?: number;
  source?: string;
  elements?: readonly unknown[];
  appState?: Record<string, unknown>;
  files?: Record<string, unknown>;
};

export const EMPTY_SCENE: Scene = {
  type: "excalidraw",
  version: 2,
  source: "https://github.com/agustinbanchio/excalidraw-jetbrains-plugin",
  elements: [],
  appState: {},
  files: {}
};

export function parseScene(contents: string, preferredTheme: Theme): Scene {
  if (!contents.trim()) {
    return {
      ...EMPTY_SCENE,
      appState: { theme: preferredTheme }
    };
  }

  const parsed = JSON.parse(contents) as Scene;
  if (
    !isRecord(parsed) ||
    (parsed.type !== undefined && parsed.type !== "excalidraw") ||
    !Array.isArray(parsed.elements) ||
    (parsed.appState !== undefined && !isRecord(parsed.appState)) ||
    (parsed.files !== undefined && !isRecord(parsed.files))
  ) {
    throw new Error("This file is not a valid Excalidraw drawing.");
  }

  const appState = sanitizeAppState(parsed.appState ?? {});
  const restored = restore(
    {
      elements: parsed.elements,
      appState,
      files: parsed.files as any
    },
    { theme: preferredTheme },
    null
  );

  const files = restored.files as Record<string, unknown>;

  return {
    ...EMPTY_SCENE,
    ...parsed,
    elements: normalizePersistedImageStatuses(restored.elements, files),
    appState: {
      theme: preferredTheme,
      ...sanitizeAppState(restored.appState as Record<string, unknown>)
    },
    files
  };
}

export function getTheme(appState: unknown): Theme {
  return (appState as Record<string, unknown> | undefined)?.theme === "dark" ? "dark" : "light";
}

export function sanitizeAppState(appState: Record<string, unknown>): Record<string, unknown> {
  const {
    collaborators,
    selectedElementIds,
    editingElement,
    resizingElement,
    draggingElement,
    ...rest
  } = appState;

  return rest;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function normalizePersistedImageStatuses(
  elements: readonly unknown[] | undefined,
  files: Record<string, unknown> | undefined
): readonly unknown[] {
  if (!elements?.length || !files) {
    return elements ?? [];
  }

  return elements.map((element) => {
    if (!isRecord(element) || element.type !== "image" || typeof element.fileId !== "string") {
      return element;
    }
    if (!hasPersistedFileData(files[element.fileId]) || element.status === "saved") {
      return element;
    }

    return {
      ...element,
      status: "saved"
    };
  });
}

function hasPersistedFileData(file: unknown): boolean {
  return isRecord(file) && typeof file.dataURL === "string" && file.dataURL.length > 0;
}

// Preserve third-party root fields when the editor saves a changed scene.
// Keep this off the normal serialization path for standard drawings.
export function extraSceneFields(scene: Scene) {
  const { type, version, source, elements, appState, files, ...extra } = scene;
  return Object.keys(extra).length ? extra : null;
}

export function withSceneFields(json: string, extra: Record<string, unknown> | null): string {
  return extra ? JSON.stringify({ ...extra, ...JSON.parse(json) }, null, 2) : json;
}

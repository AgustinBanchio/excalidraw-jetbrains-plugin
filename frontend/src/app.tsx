import React from "react";
import { flushSync } from "react-dom";
import ReactDOM from "react-dom/client";
import { CaptureUpdateAction, Excalidraw, isElementLink, languages, serializeAsJSON, useHandleLibrary } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
import { EditorDocumentState, type SceneUpdate } from "./documentState";
import { decodeDrawing, encodeDrawing, type DrawingFormat } from "./fileCodec";
import { FilePersistence } from "./filePersistence";
import {
  nativeMagnificationUpdate,
  NativeMagnificationFrames,
  ZoomCache,
  type NativeMagnificationGesture,
  type NativeMagnificationUpdate
} from "./nativeMagnification";
import { SelectionAttachments } from "./selectionAttachment";
import { withPanRaster } from "./panRaster";
import { acknowledgePan, nativePanUpdate, nativeWheelZoomUpdate } from "./nativeScroll";
import { fillMissingKeyCode } from "./keyCode";
import { excalidrawLanguageCode } from "./language";
import {
  EMPTY_SCENE,
  extraSceneFields,
  withSceneFields,
  getTheme,
  normalizePersistedImageStatuses,
  sanitizeAppState,
  type Scene,
  type Theme
} from "./scene";
import { captureSceneRevision, ScenePersistenceScheduler, type SceneSnapshot } from "./scenePersistence";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { followFile, handleFileClick, insertFiles, moveProjectLinks, updateProjectLabels } from "./projectFiles";
import type { ProjectMove } from "./projectPath";
import "./styles.css";

type Bridge = {
  attachSelection?: (packet: string) => void;
  nativeMagnificationEnabled: boolean;
  ready: (payload: string) => void;
  beginSceneTransfer: (payload: string) => void;
  appendSceneTransferChunk: (payload: string) => void;
  completeSceneTransfer: (payload: string) => void;
  saveCurrentDocument: (payload: string) => void;
  saveFinished: (payload: string) => void;
  sceneDirty: (payload: string) => void;
  themeChanged: (payload: Theme) => void;
  browseLibrary: (url: string) => void;
  openProjectFile: (path: string) => void;
  openExternalLink: (url: string) => void;
  scrollApplied: (payload: string) => void;
};

type ActiveNativeMagnification = {
  gesture: NativeMagnificationGesture;
  frames: NativeMagnificationFrames;
};

declare global {
  interface Window {
    intellijExcalidraw?: Bridge;
    excalidrawPlugin?: {
      selectionMenu: (type: string, items: unknown[]) => unknown[];
      renderSelection: (id: string) => void;
      acknowledgeSelection: (id: string) => void;
      releaseSelection: (id: string) => void;
      attachmentMessage: (message: string) => void;
      loadFile: (contents: string, preferredTheme: Theme, revision: number, format?: DrawingFormat) => Promise<void>;
      flushAndSave: (requestId?: string, resend?: boolean) => Promise<void>;
      saveError: (message: string) => void;
      moveProjectLinks: (moves: ProjectMove[]) => void;
      dropFiles: (files: string[], clientX: number, clientY: number) => void;
      missingProjectFile: () => void;
      beginMagnification: (viewportX: number, viewportY: number) => void;
      magnify: (scale: number) => void;
      endMagnification: () => void;
      scroll: (
        deltaX: number,
        deltaY: number,
        viewportX: number,
        viewportY: number,
        controlOrMeta: boolean,
        sequence: number
      ) => void;
    };
  }
}

const HELP_ATTRIBUTION_TEXT = "JetBrains Excalidraw Editor by Agustin Banchio";
const MAX_SCENE_TRANSFER_CHUNK_SIZE = 16_000;
const SCENE_PERSISTENCE_DELAY_MS = 250;
const LANGUAGE_CODE = excalidrawLanguageCode(
  new URLSearchParams(window.location.search).get("lang") ?? undefined,
  languages.map((language) => language.code)
);

function serializeScene(elements: readonly unknown[], appState: unknown, files: Record<string, unknown>): string {
  return serializeAsJSON(
    normalizePersistedImageStatuses(elements, files) as any,
    sanitizeAppState((appState ?? {}) as Record<string, unknown>) as any,
    files as any,
    "local"
  );
}

function transmitSceneUpdate(bridge: Bridge | undefined, update: SceneUpdate, saveImmediately: boolean) {
  if (!bridge) {
    return null;
  }

  const transferId = `${update.revision}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  const chunkCount = Math.max(1, Math.ceil(update.scene.length / MAX_SCENE_TRANSFER_CHUNK_SIZE));

  bridge.beginSceneTransfer(`${transferId}\n${update.revision}\n${saveImmediately ? "1" : "0"}\n${chunkCount}`);

  for (let index = 0; index < chunkCount; index += 1) {
    const start = index * MAX_SCENE_TRANSFER_CHUNK_SIZE;
    const chunk = update.scene.slice(start, start + MAX_SCENE_TRANSFER_CHUNK_SIZE);
    bridge.appendSceneTransferChunk(`${transferId}\n${chunk}`);
  }

  bridge.completeSceneTransfer(transferId);
  return transferId;
}

function notifyWhenBridgeIsReady() {
  const sendReady = () => window.intellijExcalidraw?.ready("ready");

  if (window.intellijExcalidraw) {
    sendReady();
    return;
  }

  window.addEventListener("intellij-excalidraw-bridge-ready", sendReady, { once: true });
}

function useLibraryBrowserNavigation() {
  React.useEffect(() => {
    window.name = window.name || "excalidraw_jetbrains_editor";

    const onClick = (event: MouseEvent) => {
      const browseButton = (event.target as Element | null)?.closest<HTMLAnchorElement>(
        ".library-menu-browse-button"
      );

      if (!browseButton?.href) {
        return;
      }

      event.preventDefault();

      if (window.intellijExcalidraw?.browseLibrary) {
        window.intellijExcalidraw.browseLibrary(browseButton.href);
        return;
      }

      window.open(browseButton.href, "_blank", "noopener,noreferrer");
    };

    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
}

function useLinkNavigation(api: React.RefObject<ExcalidrawImperativeAPI | null>) {
  const openLink = React.useCallback((url: string, event: Event) => {
    if (url.startsWith("project:")) {
      event.preventDefault();
      event.stopPropagation();
      followFile(url);
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(url, window.location.href);
    } catch {
      event.preventDefault();
      return;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
    const internal = parsed.origin === window.location.origin && isElementLink(parsed.href);
    if (!internal && !/^https?:\/\//i.test(url)) return;

    event.preventDefault();
    event.stopPropagation();
    if (internal) {
      // Excalidraw resolves both element and group IDs and reports missing targets.
      api.current?.scrollToContent(parsed.href, { animate: false });
    } else if (window.intellijExcalidraw?.openExternalLink) {
      window.intellijExcalidraw.openExternalLink(parsed.href);
    } else {
      window.open(parsed.href, "_blank", "noopener,noreferrer");
    }
  }, [api]);

  React.useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[href]");
      if (anchor && !anchor.matches(".library-menu-browse-button")) {
        const raw = anchor.getAttribute("href");
        openLink(raw?.startsWith("project:") ? raw : anchor.href, event);
      }
    };

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [openLink]);

  return openLink;
}

function addHelpDialogAttribution() {
  const helpDialog = document.querySelector(".excalidraw .Dialog.HelpDialog");
  const header = helpDialog?.querySelector(".HelpDialog__header");

  if (!helpDialog || !header || helpDialog.querySelector(".excalidraw-plugin-help-attribution")) {
    return;
  }

  const attribution = document.createElement("div");
  attribution.className = "excalidraw-plugin-help-attribution";
  attribution.textContent = HELP_ATTRIBUTION_TEXT;
  header.insertAdjacentElement("afterend", attribution);
}

function useHelpDialogAttribution() {
  React.useEffect(() => {
    addHelpDialogAttribution();

    const observer = new MutationObserver(addHelpDialogAttribution);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, []);
}

const SCROLLABLE_OVERFLOW = new Set(["auto", "scroll", "overlay"]);

function scrollDomAncestors(target: Element | null, deltaX: number, deltaY: number) {
  let remainingX = deltaX;
  let remainingY = deltaY;
  let element: Element | null = target;

  while (element && (remainingX !== 0 || remainingY !== 0)) {
    if (element instanceof HTMLElement) {
      const style = window.getComputedStyle(element);
      if (SCROLLABLE_OVERFLOW.has(style.overflowX) && element.scrollWidth > element.clientWidth) {
        const previous = element.scrollLeft;
        const next = Math.min(element.scrollWidth - element.clientWidth, Math.max(0, previous + remainingX));
        element.scrollLeft = next;
        remainingX -= next - previous;
      }
      if (SCROLLABLE_OVERFLOW.has(style.overflowY) && element.scrollHeight > element.clientHeight) {
        const previous = element.scrollTop;
        const next = Math.min(element.scrollHeight - element.clientHeight, Math.max(0, previous + remainingY));
        element.scrollTop = next;
        remainingY -= next - previous;
      }
    }
    element = element.parentElement;
  }

  return { deltaX: remainingX, deltaY: remainingY };
}

function acknowledgeScroll(sequence: number) {
  window.intellijExcalidraw?.scrollApplied(String(sequence));
}

function isDrawingSurface(target: EventTarget | null): target is HTMLElement {
  return target instanceof HTMLCanvasElement || target instanceof HTMLTextAreaElement || target instanceof HTMLIFrameElement;
}

function App() {
  const [initialData, setInitialData] = React.useState<Scene>(EMPTY_SCENE);
  const [theme, setTheme] = React.useState<Theme>(getTheme(EMPTY_SCENE.appState));
  const [excalidrawApi, setExcalidrawApi] = React.useState<any>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const api = React.useRef<any>(null);
  const documentState = React.useRef(new EditorDocumentState());
  const lastSerialized = React.useRef<string>("");
  const sceneId = React.useRef<string | null>(null);
  const matchesPersistedScene = React.useRef<ReturnType<typeof captureSceneRevision> | null>(null);
  const loadingTimer = React.useRef<number | undefined>(undefined);
  const loadingScene = React.useRef(false);
  const lastTheme = React.useRef<Theme | undefined>(undefined);
  const nativeMagnification = React.useRef<ActiveNativeMagnification | null>(null);
  const [zoomCache] = React.useState(() => new ZoomCache(() => {
    api.current?.updateScene({ appState: { shouldCacheIgnoreZoom: false } });
  }));
  const persistenceScheduler = React.useRef<ScenePersistenceScheduler | null>(null);
  const extraFields = React.useRef<Record<string, unknown> | null>(null);
  const pendingMoves = React.useRef<ProjectMove[]>([]);
  const movesApplied = React.useRef<(() => void)[]>([]);
  const loadGeneration = React.useRef(0);
  const persistenceActivity = React.useRef({ pending: 0, failed: false });
  const filePersistence = React.useRef<FilePersistence | null>(null);

  if (!filePersistence.current) {
    filePersistence.current = new FilePersistence(encodeDrawing, (update, save) => {
      documentState.current.updateScene(update.scene);
      sceneId.current = transmitSceneUpdate(window.intellijExcalidraw, update, save);
    });
  }

  const currentSnapshot = (): SceneSnapshot => ({
    elements: api.current.getSceneElementsIncludingDeleted(),
    appState: api.current.getAppState(),
    files: api.current.getFiles()
  });

  const isUnchanged = (snapshot: SceneSnapshot) => {
    // An undo during an export still needs to be queued behind that export.
    const { pending, failed } = persistenceActivity.current;
    return !pending && !failed && matchesPersistedScene.current?.(snapshot);
  };

  const persistSnapshot = async (snapshot: SceneSnapshot, saveImmediately: boolean) => {
    const update = documentState.current.currentUpdate();
    if (!update) return;
    const activity = persistenceActivity.current;
    if (!saveImmediately && isUnchanged(snapshot)) return;

    const serialized = withSceneFields(serializeScene(snapshot.elements, snapshot.appState, snapshot.files), extraFields.current);
    const matchesSnapshot = captureSceneRevision(snapshot);
    activity.pending++;
    if (serialized !== lastSerialized.current) window.intellijExcalidraw?.sceneDirty(`${update.revision}\n1`);
    try {
      await filePersistence.current!.persist(serialized, saveImmediately);
      activity.failed = false;
      if (activity === persistenceActivity.current) {
        lastSerialized.current = serialized;
        matchesPersistedScene.current = matchesSnapshot;
        setSaveError(null);
      }
    } catch (error) {
      activity.failed = true;
      throw error;
    } finally {
      activity.pending--;
      // An older export finishing must not mark a newer pending edit as clean.
      if (activity === persistenceActivity.current && activity.pending === 0 && !activity.failed) {
        window.intellijExcalidraw?.sceneDirty(`${update.revision}\n0`);
      }
    }
  };

  if (!persistenceScheduler.current) {
    persistenceScheduler.current = new ScenePersistenceScheduler(
      SCENE_PERSISTENCE_DELAY_MS,
      (snapshot: SceneSnapshot, saveImmediately: boolean) => {
        const generation = loadGeneration.current;
        void persistSnapshot(snapshot, saveImmediately).catch((error) => {
          if (generation === loadGeneration.current) setSaveError(String(error.message ?? error));
        });
      }
    );
  }

  const applyCachedZoom = (update: NativeMagnificationUpdate | null, currentZoom: number) => {
    if (!update || update.zoom.value === currentZoom) return;

    zoomCache.hold(currentZoom, update.zoom.value);
    // The next input or gesture must see the viewport used by this frame.
    flushSync(() => api.current.updateScene({ appState: { ...update, shouldCacheIgnoreZoom: true } }));
  };

  const applyNativeMagnification = (gesture: NativeMagnificationGesture, scale: number) => {
    const appState = api.current?.getAppState();
    if (!appState) return;

    applyCachedZoom(nativeMagnificationUpdate(appState, gesture, scale), appState.zoom.value);
  };

  const applyCachedWheelZoom = (deltaY: number, viewportX: number, viewportY: number) => {
    const appState = api.current?.getAppState();
    if (!appState || nativeMagnification.current || loadingScene.current) return;

    applyCachedZoom(nativeWheelZoomUpdate(appState, deltaY, viewportX, viewportY), appState.zoom.value);
    zoomCache.restoreOnIdle();
  };

  const finishNativeMagnification = (mode: "commit" | "pointer" | "discard") => {
    const active = nativeMagnification.current;
    nativeMagnification.current = null;
    if (mode === "discard") {
      zoomCache.discard();
    }
    if (!active) return;

    const scale = active.frames.cancel();
    if (mode === "discard") return;
    if (scale !== null && mode !== "pointer") {
      applyNativeMagnification(active.gesture, scale);
    }

    zoomCache.restoreOnIdle();
  };

  React.useEffect(() => {
    if (excalidrawApi) return handleFileClick(excalidrawApi);
  }, [excalidrawApi]);

  useLibraryBrowserNavigation();
  const openLink = useLinkNavigation(api);
  useHelpDialogAttribution();
  useHandleLibrary({ excalidrawAPI: excalidrawApi });

  React.useEffect(() => {
    const attachmentMessage = (message: string) => api.current?.setToast({ message });
    const attachments = new SelectionAttachments(
      () => loadingScene.current ? undefined : documentState.current.currentUpdate()?.revision, attachmentMessage
    );
    window.excalidrawPlugin = {
      attachmentMessage,
      selectionMenu: (type, items) => attachments.menu(type, items, window.intellijExcalidraw?.attachSelection),
      renderSelection: id => void attachments.render(id, window.intellijExcalidraw?.attachSelection),
      acknowledgeSelection: id => attachments.acknowledge(id),
      releaseSelection: id => attachments.release(id),
      moveProjectLinks(moves) {
        if (loadingScene.current || !api.current || !documentState.current.currentUpdate()) {
          pendingMoves.current.push(...moves);
        } else {
          moveProjectLinks(api.current, moves);
        }
      },
      dropFiles(paths, clientX, clientY) {
        if (!loadingScene.current && api.current && documentState.current.currentUpdate()) {
          insertFiles(api.current, paths, clientX, clientY);
        }
      },
      missingProjectFile() {
        api.current?.setToast({ message: "File unavailable in this project." });
      },
      async loadFile(contents: string, preferredTheme: Theme, revision: number, format: DrawingFormat = "json") {
        attachments.release();
        finishNativeMagnification("discard");
        const generation = ++loadGeneration.current;
        persistenceActivity.current = { pending: 0, failed: false };
        filePersistence.current!.reset(revision, format);
        window.clearTimeout(loadingTimer.current);
        persistenceScheduler.current?.cancel();
        loadingScene.current = true;
        lastSerialized.current = "";
        sceneId.current = null;
        matchesPersistedScene.current = null;
        documentState.current.beginLoad(revision);

        try {
          const scene = await decodeDrawing(contents, format, preferredTheme);
          if (generation !== loadGeneration.current) return;
          extraFields.current = format === "json" ? extraSceneFields(scene) : null;
          const nextData = {
            elements: updateProjectLabels((scene.elements ?? []) as readonly ExcalidrawElement[]),
            appState: scene.appState,
            files: scene.files
          };

          setInitialData(nextData);
          setTheme(getTheme(scene.appState));
          setLoadError(null);
          setSaveError(null);
          // The first undo should restore the loaded drawing, including after a reload.
          api.current?.history.clear();
          api.current?.updateScene({
            captureUpdate: CaptureUpdateAction.NEVER,
            elements: nextData.elements,
            appState: { ...nextData.appState, shouldCacheIgnoreZoom: false }
          });
          api.current?.addFiles?.(Object.values(nextData.files ?? {}));
          documentState.current.completeLoad(contents);
          lastTheme.current = getTheme(scene.appState);

          loadingTimer.current = window.setTimeout(() => {
            if (api.current) {
              const snapshot = currentSnapshot();
              lastSerialized.current = withSceneFields(serializeScene(snapshot.elements, snapshot.appState, snapshot.files), extraFields.current);
              // Preserve unedited image bytes. Empty/renamed JSON images are
              // intentionally encoded on their first save.
              const isImage = format === "svg" ? contents.trimStart().startsWith("<") : contents.startsWith("iVBOR");
              if (format === "json" || isImage) {
                filePersistence.current!.seed(lastSerialized.current, contents);
                sceneId.current = String(revision);
                matchesPersistedScene.current = captureSceneRevision(snapshot);
              }
            }
            loadingScene.current = false;
            if (pendingMoves.current.length && api.current) {
              moveProjectLinks(api.current, pendingMoves.current.splice(0));
            }
            movesApplied.current.splice(0).forEach(resolve => resolve());
          }, 100);
        } catch (error) {
          if (generation !== loadGeneration.current) return;
          loadingScene.current = false;
          pendingMoves.current = [];
          movesApplied.current.splice(0).forEach(resolve => resolve());
          setLoadError(error instanceof Error ? error.message : "The drawing could not be loaded.");
          console.error("Failed to load drawing", error);
        }
      },
      async flushAndSave(requestId = "", resend = false) {
        try {
          // A close request may arrive while the just-opened scene is still loading.
          if (loadingScene.current && pendingMoves.current.length) {
            await new Promise<void>(resolve => movesApplied.current.push(resolve));
          }
          persistenceScheduler.current?.cancel();
          if (!loadingScene.current && api.current && documentState.current.currentUpdate()) {
            const snapshot = currentSnapshot();
            const bridge = window.intellijExcalidraw;
            if (!resend && bridge && sceneId.current && isUnchanged(snapshot)) {
              // The IDE still has to flush any pending document write and complete the request.
              bridge.saveCurrentDocument(`${requestId}\n${sceneId.current}`);
              return;
            }
            await persistSnapshot(snapshot, true);
          }
          window.intellijExcalidraw?.saveFinished(`${requestId}\n`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          setSaveError(message);
          window.intellijExcalidraw?.saveFinished(`${requestId}\n${message}`);
        }
      },
      saveError(message: string) {
        if (message) sceneId.current = null;
        setSaveError(message || null);
      },
      beginMagnification(viewportX: number, viewportY: number) {
        if (loadingScene.current) return;

        finishNativeMagnification("commit");
        const appState = api.current?.getAppState();
        const initialZoom = appState?.zoom?.value;
        if (
          !Number.isFinite(viewportX) ||
          !Number.isFinite(viewportY) ||
          !Number.isFinite(initialZoom) ||
          initialZoom <= 0
        ) {
          return;
        }

        zoomCache.cancelRestore();
        const gesture = { initialZoom, viewportX, viewportY };
        nativeMagnification.current = {
          gesture,
          frames: new NativeMagnificationFrames(scale => applyNativeMagnification(gesture, scale))
        };
      },
      magnify(scale: number) {
        nativeMagnification.current?.frames.queue(scale);
      },
      endMagnification() {
        finishNativeMagnification("commit");
      },
      scroll(
        deltaX: number,
        deltaY: number,
        viewportX: number,
        viewportY: number,
        controlOrMeta: boolean,
        sequence: number
      ) {
        let panTime = 0;
        try {
          if (nativeMagnification.current) return;

          const target = document.elementFromPoint(viewportX, viewportY);
          if (isDrawingSurface(target)) {
            if (controlOrMeta && window.intellijExcalidraw?.nativeMagnificationEnabled) {
              applyCachedWheelZoom(deltaY, viewportX, viewportY);
              return;
            }

            const appState = api.current?.getAppState();
            if (!appState) {
              return;
            }

            const update = controlOrMeta
              ? nativeWheelZoomUpdate(appState, deltaY, viewportX, viewportY)
              : nativePanUpdate(appState, deltaX, deltaY);
            if (update) {
              const start = performance.now();
              // A pan following a wheel zoom needs the updated anchor and scale.
              const draw = () => flushSync(() => api.current.updateScene({ appState: update }));
              if (controlOrMeta) draw();
              else withPanRaster(draw);
              if (!controlOrMeta) panTime = performance.now() - start;
            }
          } else if (!controlOrMeta) {
            scrollDomAncestors(target, deltaX, deltaY);
          }
        } finally {
          acknowledgePan(panTime, () => acknowledgeScroll(sequence));
        }
      }
    };

    notifyWhenBridgeIsReady();
    const finishInterruptedMagnification = () => finishNativeMagnification("commit");
    const finishMagnificationAtPointer = () => finishNativeMagnification("pointer");
    const handleWheelZoom = (event: WheelEvent) => {
      if (!window.intellijExcalidraw?.nativeMagnificationEnabled ||
          (!event.ctrlKey && !event.metaKey) ||
          event.buttons !== 0 || !isDrawingSurface(event.target) || !event.target.closest(".excalidraw")) return;

      // Desktop mouse events can reach Chromium directly. Use the same idle timer as the native bridge.
      event.preventDefault();
      event.stopImmediatePropagation();
      applyCachedWheelZoom(event.deltaY, event.clientX, event.clientY);
    };
    window.addEventListener("blur", finishInterruptedMagnification);
    window.addEventListener("pointerdown", finishMagnificationAtPointer, true);
    window.addEventListener("wheel", handleWheelZoom, { capture: true, passive: false });

    return () => {
      window.clearTimeout(loadingTimer.current);
      persistenceScheduler.current?.cancel();
      loadGeneration.current++;
      filePersistence.current!.reset(0, "json");
      window.removeEventListener("blur", finishInterruptedMagnification);
      window.removeEventListener("pointerdown", finishMagnificationAtPointer, true);
      window.removeEventListener("wheel", handleWheelZoom, true);
      finishNativeMagnification("discard");
      attachments.release();
      delete window.excalidrawPlugin;
    };
  }, []);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      fillMissingKeyCode(event);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        event.stopImmediatePropagation();
        void window.excalidrawPlugin?.flushAndSave();
      }
    };

    const flushAfterPointerUp = () => {
      window.setTimeout(() => persistenceScheduler.current?.flush(false), 0);
    };
    const flushBeforeHiding = () => {
      if (document.visibilityState === "hidden") {
        persistenceScheduler.current?.flush(false);
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerup", flushAfterPointerUp);
    document.addEventListener("visibilitychange", flushBeforeHiding);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerup", flushAfterPointerUp);
      document.removeEventListener("visibilitychange", flushBeforeHiding);
    };
  }, []);

  return (
    <div className={loadError ? "editor-shell editor-shell--error" : "editor-shell"}>
      {saveError && !loadError && (
        <div className="save-error" role="alert">
          Unable to save: {saveError} <button onClick={() => void window.excalidrawPlugin?.flushAndSave()}>Retry save</button>
        </div>
      )}
      {loadError ? (
        <div className="load-error" role="alert">
          <h1>Unable to open this drawing</h1>
          <p>{loadError}</p>
          <p>The file has not been changed. Check its contents and reopen it.</p>
        </div>
      ) : (
        <Excalidraw
          langCode={LANGUAGE_CODE}
          // Without this prop, actions that don't return a theme (such as copying an object link) reset it to light.
          theme={theme}
          UIOptions={{ canvasActions: { saveToActiveFile: false, toggleTheme: true } }}
          initialData={initialData as any}
          libraryReturnUrl={`${window.location.origin}${window.location.pathname}`}
          validateEmbeddable={false}
          renderEmbeddable={() => null}
          onLinkOpen={({ link }, event) => {
            if (link) openLink(link, event);
          }}
          excalidrawAPI={(nextApi: any) => {
            api.current = nextApi;
            setExcalidrawApi(nextApi);
          }}
          onChange={(elements, appState, files) => {
            if (!documentState.current.currentUpdate()) {
              return;
            }

            const theme = getTheme(appState);
            if (!loadingScene.current && lastTheme.current && theme !== lastTheme.current) {
              window.intellijExcalidraw?.themeChanged(theme);
            }
            lastTheme.current = theme;
            setTheme(theme);

            if (loadingScene.current || !lastSerialized.current) {
              return;
            }

            persistenceScheduler.current?.schedule({ elements, appState, files });
          }}
        />
      )}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

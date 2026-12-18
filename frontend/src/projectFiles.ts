import {
  CaptureUpdateAction, convertToExcalidrawElements, newElementWith, viewportCoordsToSceneCoords
} from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI as Editor } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement as Element, ExcalidrawTextElement as Text } from "@excalidraw/excalidraw/element/types";
import { fileLink, movedLink, projectPath, type ProjectMove } from "./projectPath";

const color = "#1971c2";

export function followFile(link: string) {
  const path = projectPath(link);
  if (path) window.intellijExcalidraw?.openProjectFile(path);
  else window.excalidrawPlugin?.missingProjectFile();
}

function contains(e: Element, point: { x: number; y: number }) {
  if (!e.width || !e.height) return false;
  const dx = point.x - e.x - e.width / 2;
  const dy = point.y - e.y - e.height / 2;
  const sin = Math.sin(e.angle);
  const cos = Math.cos(e.angle);
  const x = Math.abs((dx * cos + dy * sin) * 2 / e.width);
  const y = Math.abs((dy * cos - dx * sin) * 2 / e.height);
  if (e.type === "ellipse") return x * x + y * y <= 1;
  if (e.type === "diamond") return x + y <= 1;
  return x <= 1 && y <= 1;
}

function labelOf(shape: Element, elements: readonly Element[]) {
  const id = shape.boundElements?.find(binding => binding.type === "text")?.id;
  return id ? elements.find(element => element.id === id && !element.isDeleted) : undefined;
}

function isShape(e: Element | undefined): e is Extract<Element, { type: "rectangle" | "diamond" | "ellipse" }> {
  return e?.type === "rectangle" || e?.type === "diamond" || e?.type === "ellipse";
}

// Let the engine wrap and position text using the same measurements as a native caption.
function layoutLabel(target: Element | undefined, text: string, style?: Text) {
  const fontFamily = style?.fontFamily ?? 2;
  const fontSize = style?.fontSize ?? 20;
  if (isShape(target)) {
    const { type, x, y, width, height, angle } = target;
    const [box, label] = convertToExcalidrawElements([{
      type, x, y, width, height, angle,
      label: { text, fontFamily, fontSize, strokeColor: color,
        textAlign: style?.textAlign, verticalAlign: style?.verticalAlign }
    }]);
    return { box, label };
  }
  const [label] = convertToExcalidrawElements([{
    type: "text", x: style?.x ?? 0, y: style?.y ?? 0, text, fontFamily, fontSize, strokeColor: color
  }]);
  return { box: null, label };
}

export function insertFiles(api: Editor, paths: string[], clientX: number, clientY: number) {
  const view = api.getAppState();
  if (!paths.length || view.viewModeEnabled || view.editingTextElement ||
      !(document.elementFromPoint(clientX, clientY) instanceof HTMLCanvasElement)) return;
  const point = viewportCoordsToSceneCoords({ clientX, clientY }, view);
  const elements: Element[] = [...api.getSceneElementsIncludingDeleted()];
  // Connectors and paths can span the whole scene. Only a text container
  // or its caption is a drop target inside those bounding boxes.
  const top = [...api.getSceneElements()].reverse().find(e =>
    (isShape(e) || e.type === "text" && e.containerId) && contains(e, point)
  );
  const target = top?.type === "text" && top.containerId
    ? elements.find(e => e.id === top.containerId) : top;
  let y = point.y;
  for (const [i, path] of paths.entries()) {
    const link = fileLink(path);
    const text = path.split("/").pop()!;
    const customData = { projectFileLabel: true };
    if (i === 0 && isShape(target)) {
      const current = labelOf(target, elements);
      if (target.locked || target.link || current?.link || current?.locked) {
        api.setToast({ message: "This shape is locked or already has a link." });
        return;
      }
      if (current) {
        elements[elements.indexOf(current)] = newElementWith(current, { link, strokeColor: color });
      } else {
        const { box, label } = layoutLabel(target, text);
        if (!box || label.type !== "text") return;
        const caption = newElementWith(label, {
          containerId: target.id, groupIds: target.groupIds, frameId: target.frameId,
          angle: target.angle, link, customData
        });
        const index = elements.indexOf(target);
        elements[index] = newElementWith(target, {
          width: box.width, height: box.height,
          boundElements: [...(target.boundElements || []), { type: "text", id: caption.id }]
        });
        elements.splice(index + 1, 0, caption);
      }
      y = target.y + target.height + 10;
    } else {
      const [label] = convertToExcalidrawElements([{
        type: "text", text, x: point.x, y, strokeColor: color, fontFamily: 2, fontSize: 20, link, customData
      }]);
      elements.push(label);
      y += label.height + 8;
    }
  }
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

export function handleFileClick(api: Editor) {
  return api.onPointerUp((tool, pointer, event) => {
    // Excalidraw records the platform shortcut (Cmd on macOS, Ctrl elsewhere) on pointer down.
    if (!pointer.withCmdOrCtrl || event.ctrlKey === event.metaKey || event.shiftKey || event.altKey ||
        tool.type !== "selection" || event.button !== 0 || pointer.drag.hasOccurred ||
        pointer.resize.isResizing || pointer.boxSelection.hasOccurred) return;
    const hit = pointer.hit.element;
    if (!hit) return;
    const text = hit.type === "text" ? hit : labelOf(hit, api.getSceneElements());
    if (text?.type !== "text" || !text.link?.startsWith("project:")) return;
    if (contains(text, pointer.origin) && contains(text, viewportCoordsToSceneCoords(event, api.getAppState()))) {
      followFile(text.link);
    }
  });
}

// A closed JSON drawing has no font metrics. Reflow just its generated captions
// when it is loaded, without marking the scene as edited.
export function updateProjectLabels(elements: readonly Element[], moves: readonly ProjectMove[] = []) {
  let index: Map<string, number> | undefined;
  let next: Element[] | undefined;
  elements.forEach((element, position) => {
    const old = element.link;
    if (!old?.startsWith("project:/")) return;
    const link = movedLink(old, moves);
    if (moves.length && link === old) return;
    const automatic = element.type === "text" && element.customData?.projectFileLabel === true &&
      element.originalText === projectPath(old)?.split("/").pop();
    const name = automatic && projectPath(link)?.split("/").pop();
    if (name && (name !== element.originalText || !moves.length)) {
      if (element.containerId) index ??= new Map(elements.map((e, i) => [e.id, i]));
      const parent = element.containerId ? index?.get(element.containerId) : undefined;
      const shape = parent === undefined ? undefined : elements[parent];
      const { box, label } = layoutLabel(shape, name, element);
      if (label.type === "text") {
        next ??= [...elements];
        if (box && shape && parent !== undefined && (box.height !== shape.height || box.width !== shape.width)) {
          const size = { width: box.width, height: box.height };
          next[parent] = moves.length ? newElementWith(shape, size) : { ...shape, ...size };
        }
        const update = {
          link, originalText: name, text: label.text, x: label.x, y: label.y,
          width: label.width, height: label.height
        };
        next[position] = moves.length ? newElementWith(element, update) : { ...element, ...update };
        return;
      }
    }
    if (old !== link) {
      next ??= [...elements];
      const customData = element.customData;
      next[position] = customData?.projectFileLabel && !automatic
        ? newElementWith(element, { link, customData: { ...customData, projectFileLabel: false } })
        : newElementWith(element, { link });
    }
  });
  return next ?? elements;
}

export function moveProjectLinks(api: Editor, moves: ProjectMove[]) {
  const elements = api.getSceneElementsIncludingDeleted();
  const updated = updateProjectLabels(elements, moves);
  if (updated !== elements) api.updateScene({ elements: updated, captureUpdate: CaptureUpdateAction.NEVER });
}

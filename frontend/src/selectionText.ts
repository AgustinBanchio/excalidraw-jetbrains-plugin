import type { ExcalidrawElement as Element } from "@excalidraw/excalidraw/element/types";
import { projectPath } from "./projectPath";

type Elements = readonly Element[];
type Edge = Extract<Element, { type: "arrow" | "line" }>;

// Use membership, never bounding-box overlap. In particular an unrelated shape
// partially covering a selected frame must not leak its text into the attachment.
export function selectionElements(elements: Elements, selected: Record<string, boolean>) {
  const live = elements.filter(el => !el.isDeleted);
  const ids = new Set(live.filter(el => selected[el.id] === true).map(el => el.id));
  const frames = new Set(live.filter(el => ids.has(el.id) &&
    (el.type === "frame" || el.type === "magicframe")).map(el => el.id));
  for (const el of live) if (el.frameId && frames.has(el.frameId)) ids.add(el.id);
  for (const el of live) if (el.type === "text" && el.containerId && ids.has(el.containerId)) ids.add(el.id);
  return live.filter(el => ids.has(el.id));
}

function isArrow(head: Edge["startArrowhead"]) {
  return head === "arrow" || head === "triangle" || head === "triangle_outline";
}

function direction(edge: Edge) {
  const pointsBack = isArrow(edge.startArrowhead);
  const pointsForward = isArrow(edge.endArrowhead);
  return pointsBack ? pointsForward ? "↔" : "←" : pointsForward ? "→" : "—";
}

function literal(value: string) {
  // Code spans keep Markdown links and markup inert. Preserve line breaks as escapes.
  const text = JSON.stringify(value);
  let longest = 0;
  for (const match of text.matchAll(/`+/g)) longest = Math.max(longest, match[0].length);
  const fence = "`".repeat(1 + longest);
  return fence + " " + text + " " + fence;
}

// Both formats describe the same graph. No raw element metadata, binary files,
// document identifiers or URLs for objects outside the selection.
export function describeSelection(elements: Elements) {
  const ids = new Map(elements.map((el, i) => [el.id, "E" + (i + 1)]));
  const groups = new Map<string, string>();
  const captions = new Map<string, number[]>();
  const endpoint = (binding: Edge["startBinding"]) =>
    binding ? ids.get(binding.elementId) ?? "outside selection" : "unbound";
  const records = elements.map((el, index) => {
    const container = el.type === "text" && el.containerId ? ids.get(el.containerId) : undefined;
    if (container) {
      const labels = captions.get(container) ?? [];
      labels.push(index);
      captions.set(container, labels);
    }
    const edge = el.type === "arrow" || el.type === "line" ? {
      start: endpoint(el.startBinding), end: endpoint(el.endBinding), direction: direction(el),
      startHead: el.startArrowhead, endHead: el.endArrowhead
    } : undefined;
    return {
      id: ids.get(el.id)!, type: el.type,
      text: el.type === "text" ? el.originalText ?? el.text :
        el.type === "frame" || el.type === "magicframe" ? el.name ?? undefined : undefined,
      projectFile: el.link ? projectPath(el.link) ?? undefined : undefined,
      x: el.x, y: el.y, width: el.width, height: el.height, angle: el.angle,
      groups: el.groupIds.map(key => {
        if (!groups.has(key)) groups.set(key, "G" + (groups.size + 1));
        return groups.get(key)!;
      }),
      frame: el.frameId ? ids.get(el.frameId) : undefined,
      container, edge
    };
  });

  const objects: string[] = [], links: string[] = [];
  for (const record of records) {
    if (record.container) continue;
    const descriptions: string[] = [];
    const { id, type, edge } = record;
    if (edge) {
      descriptions.push(edge.start + " " + edge.direction + " " + edge.end);
      if (edge.startHead && !isArrow(edge.startHead)) descriptions.push("start " + edge.startHead);
      if (edge.endHead && !isArrow(edge.endHead)) descriptions.push("end " + edge.endHead);
    }
    for (const item of [record, ...(captions.get(id) ?? []).map(index => records[index])]) {
      if (item.text) descriptions.push(literal(item.text));
      if (item.projectFile) descriptions.push("file " + literal(item.projectFile));
    }
    if (record.frame) descriptions.push("in " + record.frame);
    if (record.groups.length) descriptions.push(record.groups.join(", "));
    if (type === "image" || type === "freedraw") descriptions.push("visual content omitted");
    (edge ? links : objects).push(["- " + id + " (" + type + ")", ...descriptions].join(" · "));
  }
  const lines = ["# Excalidraw selection"];
  if (objects.length) lines.push("", "## Elements", objects.join("\n"));
  if (links.length) lines.push("", "## Connections", links.join("\n"));
  return { markdown: lines.join("\n"), json: JSON.stringify({ version: 1, elements: records }) };
}

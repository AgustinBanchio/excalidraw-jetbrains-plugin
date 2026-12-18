export type ProjectMove = readonly [from: string, to: string, directory: boolean];

const prefix = "project:/";

export function fileLink(path: string) {
  return prefix + path.split("/").map(encodeURIComponent).join("/");
}

export function projectPath(link: string): string | null {
  if (!link.startsWith(prefix) || /[?#]/.test(link)) return null;
  try {
    const parts = link.slice(prefix.length).split("/").map(decodeURIComponent);
    if (parts.some(part => !part || part === "." || part === ".." || /[\\/:\x00-\x1f\x7f]/.test(part))) {
      return null;
    }
    return parts.join("/");
  } catch {
    return null;
  }
}

export function movedLink(link: string, moves: readonly ProjectMove[]) {
  for (const [from, to, directory] of moves) {
    if (directory ? link.startsWith(from + "/") : link === from) {
      link = to + link.slice(from.length);
    }
  }
  return link;
}

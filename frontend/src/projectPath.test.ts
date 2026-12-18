import { describe, expect, it } from "vitest";
import { fileLink, movedLink, projectPath } from "./projectPath";

describe("project file paths", () => {
  it("encodes each segment once and preserves a literal percent escape", () => {
    const path = "д/one + two #%2F?.md";
    const link = "project:/%D0%B4/one%20%2B%20two%20%23%252F%3F.md";
    expect(fileLink(path)).toBe(link);
    expect(projectPath(link)).toBe(path);
  });

  it.each(["project://host/x", "project:/", "project:/../x", "project:/%2E%2e/x",
    "project:/a%2fb", "project:/a%5Cb", "project:/C%3A/x", "project:/a%00b",
    "project:/a#hash", "project:/a?query", "project:/bad%xx", "file:///x", "https://example.org"
  ])("rejects %s", (link) => expect(projectPath(link)).toBeNull());

  it("follows a file and directory in order and respects segment boundaries", () => {
    const moves = [
      ["project:/a/a.kt", "project:/b/a.kt", false],
      ["project:/b", "project:/c", true]
    ] as const;
    expect(movedLink("project:/a/a.kt", moves)).toBe("project:/c/a.kt");
    expect(movedLink("project:/a/a.kt.old", moves)).toBe("project:/a/a.kt.old");
    expect(movedLink("project:/bb/a.kt", moves)).toBe("project:/bb/a.kt");
  });
});

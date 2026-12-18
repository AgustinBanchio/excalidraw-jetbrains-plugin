import { describe, expect, it } from "vitest";
import { excalidrawLanguageCode } from "./language";

const available = ["en", "de-DE", "ja-JP", "ko-KR", "nb-NO", "pt-BR", "pt-PT", "zh-CN", "zh-TW"];

describe("excalidrawLanguageCode", () => {
  it.each([
    ["zh-CN", "zh-CN"],
    ["zh", "zh-CN"],
    ["zh-Hans-SG", "zh-CN"],
    ["zh-TW", "zh-TW"],
    ["zh-HK", "zh-TW"],
    ["zh-Hant", "zh-TW"],
    ["ja", "ja-JP"],
    ["ko-KR", "ko-KR"],
    ["de-AT", "de-DE"],
    ["pt-PT", "pt-PT"],
    ["pt", "pt-BR"],
    ["no-NO", "nb-NO"],
    ["en-US", "en"],
  ])("maps %s to %s", (tag, expected) => {
    expect(excalidrawLanguageCode(tag, available)).toBe(expected);
  });

  it("falls back to English for missing, unknown or malformed tags", () => {
    expect(excalidrawLanguageCode(undefined, available)).toBe("en");
    expect(excalidrawLanguageCode("fr-FR", available)).toBe("en");
    expect(excalidrawLanguageCode("not a tag!", available)).toBe("en");
  });
});

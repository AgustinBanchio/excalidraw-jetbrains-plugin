import { describe, expect, it } from "vitest";
import { fillMissingKeyCode } from "./keyCode";

const filled = (keyCode: number, code = "") => {
  const event = { keyCode, code } as KeyboardEvent;
  fillMissingKeyCode(event);
  return event.code;
};

describe("fillMissingKeyCode", () => {
  it("fills letters and digits", () => {
    expect(filled(68)).toBe("KeyD");
    expect(filled(49)).toBe("Digit1");
  });

  it("keeps the code reported by the browser", () => {
    expect(filled(89, "KeyZ")).toBe("KeyZ");
  });

  it("leaves other keys alone", () => {
    for (const keyCode of [0, 16, 46, 112, 187, 189, 229]) expect(filled(keyCode)).toBe("");
  });
});

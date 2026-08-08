import { describe, expect, test } from "bun:test";
import { clipboardCandidates } from "../scripts/clipboard";

describe("clipboard command selection", () => {
  test("uses pbcopy on macOS", () => expect(clipboardCandidates("darwin", {})).toEqual([{ command: "pbcopy", args: [] }]));
  test("uses native Windows commands", () => expect(clipboardCandidates("win32", {}).map((item) => item.command)).toEqual(["clip.exe", "powershell.exe"]));
  test("prefers wl-copy in Wayland", () => expect(clipboardCandidates("linux", { WAYLAND_DISPLAY: "wayland-0" })[0]?.command).toBe("wl-copy"));
  test("falls back to X11 commands", () => expect(clipboardCandidates("linux", {}).map((item) => item.command)).toEqual(["xclip", "xsel"]));
});

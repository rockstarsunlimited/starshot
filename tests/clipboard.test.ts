import { describe, expect, test } from "bun:test";
import { clipboardCandidates, clipboardEnvironment } from "../scripts/clipboard";

describe("clipboard command selection", () => {
  test("uses pbcopy on macOS", () => expect(clipboardCandidates("darwin", {})).toEqual([{ command: "pbcopy", args: [] }]));
  test("uses native Windows commands", () => expect(clipboardCandidates("win32", {}).map((item) => item.command)).toEqual(["clip.exe", "powershell.exe"]));
  test("prefers wl-copy in Wayland", () => expect(clipboardCandidates("linux", { WAYLAND_DISPLAY: "wayland-0" })[0]?.command).toBe("wl-copy"));
  test("falls back to X11 commands", () => expect(clipboardCandidates("linux", {}).map((item) => item.command)).toEqual(["xclip", "xsel"]));
  test("identifies a headless Linux session", () => expect(clipboardEnvironment("linux", {}).session).toBe("none"));
  test("identifies Wayland and X11 sessions", () => {
    expect(clipboardEnvironment("linux", { WAYLAND_DISPLAY: "wayland-0" }).session).toBe("wayland");
    expect(clipboardEnvironment("linux", { DISPLAY: ":0" }).session).toBe("x11");
  });
});

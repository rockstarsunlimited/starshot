import { spawnSync } from "node:child_process";

export interface ClipboardCommand {
  command: string;
  args: string[];
}

export function clipboardCandidates(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): ClipboardCommand[] {
  if (platform === "darwin") return [{ command: "pbcopy", args: [] }];
  if (platform === "win32") {
    return [
      { command: "clip.exe", args: [] },
      { command: "powershell.exe", args: ["-NoProfile", "-Command", "$input | Set-Clipboard"] },
    ];
  }
  return [
    ...(env["WAYLAND_DISPLAY"] ? [{ command: "wl-copy", args: [] }] : []),
    { command: "xclip", args: ["-selection", "clipboard"] },
    { command: "xsel", args: ["--clipboard", "--input"] },
  ];
}

export function copyToClipboard(text: string): string {
  for (const candidate of clipboardCandidates()) {
    const result = spawnSync(candidate.command, candidate.args, { input: text, stdio: ["pipe", "ignore", "ignore"] });
    if (!result.error && result.status === 0) return candidate.command;
  }
  throw new Error("No supported clipboard command was found");
}

import { join } from "node:path";

function homeDir(): string {
  return process.env["HOME"] ?? "";
}

export function starshotConfigDir(platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") {
    return join(homeDir(), "Library/Application Support/Starshot");
  }
  if (platform === "win32") {
    return join(process.env["APPDATA"] ?? join(homeDir(), "AppData/Roaming"), "Starshot");
  }

  return join(process.env["XDG_CONFIG_HOME"] ?? join(homeDir(), ".config"), "starshot");
}

export function starshotStateDir(platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") return starshotConfigDir(platform);
  if (platform === "win32") {
    return join(process.env["LOCALAPPDATA"] ?? join(homeDir(), "AppData/Local"), "Starshot");
  }
  return join(process.env["XDG_STATE_HOME"] ?? join(homeDir(), ".local/state"), "starshot");
}

import { join } from "node:path";

function homeDir(): string {
  return process.env["HOME"] ?? "";
}

export function starshotConfigDir(platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") {
    return join(homeDir(), "Library/Application Support/Starshot");
  }

  return join(process.env["XDG_CONFIG_HOME"] ?? join(homeDir(), ".config"), "starshot");
}

export function starshotStateDir(platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") return starshotConfigDir(platform);
  return join(process.env["XDG_STATE_HOME"] ?? join(homeDir(), ".local/state"), "starshot");
}

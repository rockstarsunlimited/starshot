#!/usr/bin/env bun
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { migrateLegacyStarshotHome, starshotConfigDir } from "./platform-paths";

const command = process.argv[2] ?? "show";
const directory = starshotConfigDir();
const profile = process.env["STARSHOT_PROFILE"] ?? join(directory, "starshot.env");

function redactedProfile(): string {
  if (!existsSync(profile)) throw new Error(`Starshot is not configured. Run: starshot setup`);
  return readFileSync(profile, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => /^(AUTH_TOKEN|OP_TOKEN)=/.test(line) ? `${line.split("=", 1)[0]}=<redacted>` : line)
    .join("\n");
}

try {
  switch (command) {
    case "path":
      console.log(directory);
      break;
    case "show":
      console.log(redactedProfile());
      break;
    case "edit": {
      if (!existsSync(profile)) throw new Error(`Starshot is not configured. Run: starshot setup`);
      const editor = process.env["VISUAL"] ?? process.env["EDITOR"];
      if (!editor) throw new Error("Set VISUAL or EDITOR, then run `starshot config edit` again.");
      const result = spawnSync(editor, [profile], { stdio: "inherit", shell: true });
      process.exit(result.status ?? 1);
    }
    case "migrate": {
      const fromIndex = process.argv.indexOf("--from");
      const selectedSource = fromIndex >= 0 ? process.argv[fromIndex + 1] : undefined;
      const result = migrateLegacyStarshotHome({}, selectedSource);
      console.log(result.migrated ? `Moved ${result.source} to ${result.destination}.` : `Starshot home: ${result.destination}`);
      break;
    }
    default:
      throw new Error("Usage: starshot config [show|path|edit|migrate]");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

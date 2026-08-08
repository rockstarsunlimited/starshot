#!/usr/bin/env bun
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { legacyStarshotDirs, migrateLegacyStarshotHome, starshotConfigDir } from "./platform-paths";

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

function selectedSourceArgument(): string | undefined {
  const fromIndex = process.argv.indexOf("--from");
  if (fromIndex < 0) return undefined;
  const parts = process.argv.slice(fromIndex + 1).filter((part) => !part.startsWith("--"));
  if (parts.length === 0) throw new Error("--from requires a legacy directory.");
  const raw = parts.join(" ").replace(/^~(?=$|[\\/])/, homedir());
  return resolve(raw);
}

function populatedLegacyDirectories(): string[] {
  return legacyStarshotDirs().filter((path) => existsSync(path) && readdirSync(path).length > 0);
}

async function chooseMigrationSource(error: unknown): Promise<string> {
  const choices = populatedLegacyDirectories();
  if (choices.length < 2) throw error;

  console.error(error instanceof Error ? error.message : String(error));
  console.log("\nChoose the Starshot data to keep:");
  choices.forEach((path, index) => console.log(`  ${index + 1}. ${path}`));
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    while (true) {
      const answer = (await rl.question(`Selection [1-${choices.length}]: `)).trim();
      const index = Number(answer) - 1;
      if (Number.isInteger(index) && index >= 0 && index < choices.length) return choices[index]!;
      console.error(`Enter a number from 1 to ${choices.length}.`);
    }
  } finally {
    rl.close();
  }
}

async function migrate(): Promise<void> {
  const selected = selectedSourceArgument();
  try {
    const result = migrateLegacyStarshotHome({}, selected);
    console.log(result.migrated ? `Moved ${result.source} to ${result.destination}.` : `Starshot home: ${result.destination}`);
  } catch (error) {
    if (selected) throw error;
    const chosen = await chooseMigrationSource(error);
    const result = migrateLegacyStarshotHome({}, chosen);
    console.log(`Moved ${result.source} to ${result.destination}.`);
  }
}

async function main(): Promise<void> {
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
    case "migrate":
      await migrate();
      break;
    default:
      throw new Error("Usage: starshot config [show|path|edit|migrate]");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

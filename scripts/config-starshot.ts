#!/usr/bin/env bun
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import { createInterface } from "node:readline/promises";
import {
  legacyStarshotDirs,
  migrateLegacyStarshotHome,
  replaceStarshotHome,
  starshotConfigDir,
} from "./platform-paths";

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
  return resolve(parts.join(" ").replace(/^~(?=$|[\\/])/, homedir()));
}

function populatedLegacyDirectories(): string[] {
  return legacyStarshotDirs().filter((path) => existsSync(path) && readdirSync(path).length > 0);
}

interface ChoiceSummary {
  path: string;
  hasToken: boolean;
  hasProject: boolean;
  modified: Date;
  score: number;
}

function summarize(path: string): ChoiceSummary {
  const profilePath = join(path, "starshot.env");
  const source = existsSync(profilePath) ? readFileSync(profilePath, "utf8") : "";
  const hasToken = /^AUTH_TOKEN=.+$/m.test(source);
  const hasProject = /^STARSHOT_PROJECT_ID=.+$/m.test(source);
  const modified = existsSync(profilePath) ? statSync(profilePath).mtime : statSync(path).mtime;
  return { path, hasToken, hasProject, modified, score: (hasToken ? 4 : 0) + (hasProject ? 2 : 0) + modified.getTime() / 1e15 };
}

async function chooseMigrationSource(paths: string[], reason?: unknown): Promise<string> {
  if (reason) console.error(reason instanceof Error ? reason.message : String(reason));
  const summaries = paths.map(summarize);
  const recommended = summaries.reduce((best, item) => item.score > best.score ? item : best);
  console.log("\nChoose the Starshot data to keep:");
  summaries.forEach((item, index) => {
    const fields = [item.hasToken ? "token" : "no token", item.hasProject ? "project" : "no project"];
    console.log(`  ${index + 1}. ${item.path}${item === recommended ? " (recommended)" : ""}`);
    console.log(`     ${fields.join(", ")}; modified ${item.modified.toISOString()}`);
  });
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    while (true) {
      const answer = (await rl.question(`Selection [1-${paths.length}, default ${summaries.indexOf(recommended) + 1}]: `)).trim();
      const index = answer ? Number(answer) - 1 : summaries.indexOf(recommended);
      if (Number.isInteger(index) && index >= 0 && index < paths.length) return paths[index]!;
      console.error(`Enter a number from 1 to ${paths.length}.`);
    }
  } finally {
    rl.close();
  }
}

async function migrate(): Promise<void> {
  const selected = selectedSourceArgument();
  const legacy = populatedLegacyDirectories();
  const hasCurrent = existsSync(directory) && readdirSync(directory).length > 0;

  if (hasCurrent && legacy.length > 0) {
    const chosen = selected ?? await chooseMigrationSource([directory, ...legacy]);
    if (chosen === directory) {
      console.log(`Keeping ${directory}. Legacy data was left untouched.`);
      return;
    }
    const result = replaceStarshotHome(chosen);
    console.log(`Moved ${result.source} to ${result.destination}.`);
    console.log(`Previous data was backed up to ${result.backup}.`);
    return;
  }

  try {
    const result = migrateLegacyStarshotHome({}, selected);
    console.log(result.migrated ? `Moved ${result.source} to ${result.destination}.` : `Starshot home: ${result.destination}`);
  } catch (error) {
    if (selected) throw error;
    const chosen = await chooseMigrationSource(legacy, error);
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

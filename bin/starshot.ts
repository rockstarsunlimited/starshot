#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { migrateLegacyStarshotHome, starshotConfigDir } from "../scripts/platform-paths";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const requestedCommand = process.argv[2] ?? "help";
const aliases: Record<string, string> = { upload: "upload-file", history: "list" };
const command = aliases[requestedCommand] ?? requestedCommand;
const args = process.argv.slice(3);

const scripts: Record<string, string> = {
  setup: "scripts/setup-starshot.ts",
  "config:check": "scripts/manage-worker.ts",
  deploy: "scripts/manage-worker.ts",
  install: "scripts/install-macos-finder-service.sh",
  "finder-auth": "scripts/prepare-finder-auth.ts",
  "finder-upload": "scripts/macos-finder-upload.sh",
  agent: "scripts/agent-screenshot.ts",
  "agent-file": "scripts/agent-screenshot.ts",
  last: "scripts/list-urls.ts",
  list: "scripts/list-urls.ts",
  copy: "scripts/list-urls.ts",
  sync: "scripts/sync-queue.ts",
  status: "scripts/sync-queue.ts",
  config: "scripts/config-starshot.ts",
  doctor: "scripts/doctor-starshot.ts",
};

const varlockCommands = [
  "agent",
  "agent-file",
  "upload-file",
  "last",
  "list",
  "copy",
  "sync",
  "status",
] as const;

function help(): void {
  console.log(`Starshot

Usage:
  starshot setup
  starshot upload <image> [--scope humans|agents]
  starshot history [--since 1h|1d] [--scope humans|agents]
  starshot history --copy
  starshot doctor [--offline]
  starshot config [show|path|edit|migrate]

Advanced commands:
  starshot config:check
  starshot deploy
  starshot install
  starshot finder-auth
  starshot agent [--format path|url|env|json] [--upload]
  starshot agent-file <image> [--format path|url|env|json]
  starshot upload-file <image> [--scope humans|agents]
  starshot finder-upload <image> [image ...]
  starshot last [--scope humans|agents]
  starshot list [--since 1h|1d] [--scope humans|agents]
  starshot copy [--since 1h|1d] [--scope humans|agents]
Run \`starshot <command> --help\` for command-specific help.`);
}

const commandHelp: Record<string, string> = {
  setup: "Usage: starshot setup [--advanced] [--connect|--repair] [--yes]",
  "upload-file": "Usage: starshot upload <image> [--scope humans|agents]",
  list: "Usage: starshot history [--since 1h|1d] [--scope humans|agents] [--format table|json|url]",
  copy: "Usage: starshot copy [--since 1h|1d] [--scope humans|agents]",
  doctor: "Usage: starshot doctor [--offline]",
  config: "Usage: starshot config [show|path|edit|migrate [--from <legacy-directory>]]",
  deploy: "Usage: starshot deploy",
  "config:check": "Usage: starshot config:check",
  agent: "Usage: starshot agent [--format path|url|env|json] [--upload]",
  "agent-file": "Usage: starshot agent-file <image> [--format path|url|env|json] [--upload]",
};

if (command === "help" || command === "--help" || command === "-h") {
  help();
  process.exit(0);
}

if (command === "version" || command === "--version" || command === "-v") {
  const manifest = await Bun.file(resolve(root, "package.json")).json() as { version: string };
  console.log(`starshot ${manifest.version}`);
  process.exit(0);
}

if (args.includes("--help") || args.includes("-h")) {
  console.log(commandHelp[command] ?? `No help is available for ${requestedCommand}.`);
  process.exit(commandHelp[command] ? 0 : 1);
}

if (!(command === "config" && args[0] === "migrate") &&
  !process.env["STARSHOT_PROFILE"] && !process.env["STARSHOT_STATE_DIR"] && !process.env["STARSHOT_WRANGLER_CONFIG"]) {
  try {
    const migration = migrateLegacyStarshotHome();
    if (migration.migrated) console.error(`Moved Starshot data from ${migration.source} to ${migration.destination}.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error("Resolve this with: starshot config migrate");
    process.exit(1);
  }
}

if (["install", "finder-auth", "finder-upload"].includes(command) && process.platform !== "darwin") {
  console.error(`${requestedCommand} is only available on macOS.`);
  process.exit(1);
}

const script = scripts[command];
const commandArgs =
  command === "agent-file"
    ? ["--mode", "file", ...args]
    : requestedCommand === "history" && args.includes("--copy")
      ? args.filter((arg) => arg !== "--copy")
      : args;

const userProfilePath = process.env["STARSHOT_PROFILE"] ??
  join(starshotConfigDir(), "starshot.env");
const userWranglerPath = process.env["STARSHOT_WRANGLER_CONFIG"] ??
  join(starshotConfigDir(), "wrangler.toml");
const legacyProfilePath = resolve(root, ".varlock/profiles/starshot.env");

if (varlockCommands.some((varlockCommand) => varlockCommand === command) && process.env["STARSHOT_VARLOCK_WRAPPED"] !== "1") {
  const profilePath = (await Bun.file(userProfilePath).exists()) ? userProfilePath : legacyProfilePath;
  const varlockArgs = ["varlock", "run", "-p", ".env.schema"];
  try {
    if (await Bun.file(profilePath).exists()) {
      varlockArgs.push("-p", profilePath);
    }
  } catch {
    // Fall back to schema-only resolution.
  }
  varlockArgs.push("--", resolve(root, "bin/starshot.ts"), command, ...args);

  const result = spawnSync("bunx", varlockArgs, {
    cwd: root,
    env: { ...process.env, STARSHOT_VARLOCK_WRAPPED: "1" },
    stdio: "inherit",
  });
  process.exit(result.status ?? 1);
}

if (command === "upload-file") {
  const installedNative = resolve(dirname(process.argv[1] ?? ""), process.platform === "win32" ? "starshot-native.exe" : "starshot-native");
  const nativeCommand = process.env["STARSHOT_NATIVE_BIN"] ??
    ((await Bun.file(installedNative).exists()) ? installedNative : "cargo");
  const nativeArgs = nativeCommand === "cargo"
    ? ["run", "--quiet", "--", "upload-file", ...args]
    : ["upload-file", ...args];
  const result = spawnSync(nativeCommand, nativeArgs, {
    cwd: root,
    env: process.env,
    stdio: "inherit",
  });
  if (result.error) {
    console.error(`${nativeCommand} failed: ${result.error.message}`);
  }
  process.exit(result.status ?? 1);
}

if (!script) {
  console.error(`Unknown command: ${command}`);
  help();
  process.exit(1);
}

const scriptPath = resolve(root, script);
const executable = script.endsWith(".ts") ? process.execPath : scriptPath;
const executableArgs = script.endsWith(".ts") ? [scriptPath, ...commandArgs] : commandArgs;
const result = spawnSync(executable, executableArgs, {
  cwd: root,
  env: {
    ...process.env,
    STARSHOT_EXECUTABLE:
      process.env["STARSHOT_EXECUTABLE"] ??
      resolve(process.argv[1] ?? resolve(root, "bin/starshot.ts")),
    STARSHOT_LIST_COMMAND: requestedCommand === "history" && args.includes("--copy") ? "copy" : command,
    STARSHOT_MANAGE_COMMAND: command,
    STARSHOT_WRANGLER_CONFIG: userWranglerPath,
    STARSHOT_SYNC_COMMAND: command,
  },
  stdio: "inherit",
});

process.exit(result.status ?? 1);

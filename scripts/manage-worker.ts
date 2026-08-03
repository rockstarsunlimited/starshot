#!/usr/bin/env bun
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { starshotConfigDir } from "./platform-paths";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const command = process.env["STARSHOT_MANAGE_COMMAND"] ?? process.argv[2] ?? "config:check";
const configPath = process.env["STARSHOT_WRANGLER_CONFIG"] ??
  resolve(starshotConfigDir(), "wrangler.toml");
const profilePath = process.env["STARSHOT_PROFILE"] ??
  resolve(starshotConfigDir(), "starshot.env");

if (!existsSync(configPath)) {
  console.error(`Worker config not found: ${configPath}`);
  console.error("Run `starshot setup` first.");
  process.exit(1);
}
if (!existsSync(profilePath)) {
  console.error(`Starshot profile not found: ${profilePath}`);
  console.error("Run `starshot setup` first.");
  process.exit(1);
}

const sourceConfig = readFileSync(configPath, "utf8");
const sourceProfile = readFileSync(profilePath, "utf8");
function profileValue(name: string): string | undefined {
  const match = sourceProfile.match(new RegExp(`^${name}=\"((?:\\\\.|[^\"])*)\"$`, "m"));
  return match?.[1]?.replaceAll('\\"', '"').replaceAll("\\\\", "\\");
}
const cloudflareAccountId = process.env["CLOUDFLARE_ACCOUNT_ID"] ?? profileValue("CLOUDFLARE_ACCOUNT_ID");
const wranglerProfile = process.env["STARSHOT_WRANGLER_PROFILE"] ?? profileValue("STARSHOT_WRANGLER_PROFILE") ?? "";
const missingConfigFields = [
  ["Worker name", /^name = "[^"]+"$/m],
  ["Worker entry point", /^main = "[^"]+"$/m],
  ["R2 bucket", /^bucket_name = "[^"]+"$/m],
].filter(([, pattern]) => !(pattern as RegExp).test(sourceConfig));
const missingProfileFields = ["PUBLIC_BASE_URL", "STARSHOT_UPLOAD_URL", "AUTH_TOKEN"]
  .filter((key) => !new RegExp(`^${key}=.+$`, "m").test(sourceProfile));

if (missingConfigFields.length > 0 || missingProfileFields.length > 0) {
  for (const [label] of missingConfigFields) console.error(`Worker config is missing: ${label}`);
  for (const key of missingProfileFields) console.error(`Starshot profile is missing: ${key}`);
  process.exit(1);
}

if (command === "config:check") {
  console.log("Starshot configuration is valid.");
  console.log(`Profile: ${profilePath}`);
  console.log(`Worker config: ${configPath}`);
  process.exit(0);
}

if (command !== "deploy") {
  console.error(`Unknown Worker management command: ${command}`);
  process.exit(1);
}

const runtimeDir = mkdtempSync(join(tmpdir(), "starshot-wrangler-"));
const runtimeConfig = join(runtimeDir, "wrangler.toml");
const absoluteMain = resolve(root, "build/index.js").replaceAll("\\", "\\\\").replaceAll('"', '\\"');
const config = sourceConfig.replace(
  /^main = "[^"]*"$/m,
  `main = "${absoluteMain}"`,
);
writeFileSync(runtimeConfig, config);

try {
  const deployArgs = ["wrangler", "deploy", "-c", runtimeConfig];
  if (wranglerProfile) deployArgs.push("--profile", wranglerProfile);
  if (process.env["STARSHOT_DEPLOY_DRY_RUN"] === "1") deployArgs.push("--dry-run");
  const result = spawnSync("bunx", deployArgs, {
    cwd: root,
    env: { ...process.env, ...(cloudflareAccountId ? { CLOUDFLARE_ACCOUNT_ID: cloudflareAccountId } : {}) },
    stdio: "inherit",
  });
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(runtimeDir, { recursive: true, force: true });
}

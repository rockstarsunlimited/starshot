#!/usr/bin/env bun
import { closeSync, existsSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin") {
  console.error("Finder authentication is only available on macOS.");
  process.exit(1);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const profilePath = process.env["STARSHOT_PROFILE"] ??
  resolve(process.env["HOME"] ?? "", "Library/Application Support/Starshot/starshot.env");
const localVarlock = resolve(root, "node_modules/.bin/varlock");
const varlockCommand = existsSync(localVarlock) ? localVarlock : "varlock";

if (!existsSync(profilePath)) {
  console.error(`Starshot profile not found: ${profilePath}`);
  console.error("Run `starshot setup` first.");
  process.exit(1);
}

console.log("Authenticate once to authorize Finder uploads.");
const resolved = spawnSync(
  varlockCommand,
  ["printenv", "-p", resolve(root, ".env.schema"), "-p", profilePath, "AUTH_TOKEN"],
  { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] },
);
const token = resolved.stdout.trim();
if (resolved.status !== 0 || !token) {
  console.error("Could not resolve AUTH_TOKEN from Varlock/Keychain.");
  process.exit(resolved.status ?? 1);
}

const credentialDir = mkdtempSync(join(tmpdir(), "starshot-keychain-"));
const credentialPath = join(credentialDir, "credential-input");
writeFileSync(credentialPath, `${token}\n${token}\n`, { mode: 0o600 });
const credentialFd = openSync(credentialPath, "r");
let stored;
try {
  stored = spawnSync(
    "/usr/bin/security",
    [
      "add-generic-password",
      "-U",
      "-s", "co.rockstarsunlimited.starshot",
      "-a", "finder-upload-token",
      "-T", "/usr/bin/security",
      "-w",
    ],
    { encoding: "utf8", stdio: [credentialFd, "ignore", "pipe"] },
  );
} finally {
  closeSync(credentialFd);
  rmSync(credentialDir, { recursive: true, force: true });
}
if (stored.status !== 0) {
  if (stored.stderr.trim()) console.error(stored.stderr.trim());
  console.error("Could not store the Finder upload credential in macOS Keychain.");
  process.exit(stored.status ?? 1);
}

const verified = spawnSync(
  "/usr/bin/security",
  ["find-generic-password", "-s", "co.rockstarsunlimited.starshot", "-a", "finder-upload-token", "-w"],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
if (verified.status !== 0 || verified.stdout.trim() !== token) {
  console.error("The Finder upload credential could not be verified.");
  process.exit(verified.status ?? 1);
}

console.log("Finder upload authentication is ready.");

#!/usr/bin/env bun
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { clipboardEnvironment } from "./clipboard";
import { legacyStarshotDirs, starshotConfigDir } from "./platform-paths";

const offline = process.argv.includes("--offline");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const directory = starshotConfigDir();
const profile = process.env["STARSHOT_PROFILE"] ?? join(directory, "starshot.env");
const workerConfig = process.env["STARSHOT_WRANGLER_CONFIG"] ?? join(directory, "wrangler.toml");
let failures = 0;
function report(ok: boolean, label: string, detail = ""): void {
  console.log(`${ok ? "✓" : "✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}
function optional(ok: boolean, label: string, detail: string): void {
  console.log(`${ok ? "✓" : "!"} ${label} — ${detail}`);
}
function available(command: string, args: string[] = ["--version"]): boolean {
  const result = spawnSync(command, args, { stdio: "ignore" });
  return !result.error && result.status === 0;
}
function resolvedProfileValue(key: string): string {
  const direct = process.env[key];
  if (direct) return direct;
  if (!existsSync(profile)) return "";
  const result = spawnSync("bunx", ["varlock", "printenv", "-p", resolve(root, ".env.schema"), "-p", profile, key], {
    cwd: root,
    env: process.env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (result.status === 0) return result.stdout.trim();
  const source = readFileSync(profile, "utf8");
  const raw = source.match(new RegExp(`^${key}="((?:\\\\.|[^"])*)"$`, "m"))?.[1] ?? "";
  if (/^(op|keychain)\(/.test(raw)) return "";
  return raw.replaceAll('\\"', '"').replaceAll("\\\\", "\\");
}

console.log(`Starshot doctor\nHome: ${directory}\n`);
const manifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as { version: string };
report(Boolean(manifest.version), "Version", manifest.version);
report(existsSync(profile), "Profile", profile);
report(existsSync(workerConfig), "Worker configuration", workerConfig);
const source = existsSync(profile) ? readFileSync(profile, "utf8") : "";
for (const key of ["STARSHOT_UPLOAD_URL", "AUTH_TOKEN", "STARSHOT_PROJECT_ID"]) {
  const present = new RegExp(`^${key}=.+$`, "m").test(source);
  const detail = present
    ? key === "AUTH_TOKEN" ? "credential present (redacted)" : "configured"
    : key === "AUTH_TOKEN" ? "missing; run `starshot config migrate` or `starshot setup --repair`" : "missing";
  if (key === "STARSHOT_PROJECT_ID") optional(present, key, present ? detail : "optional for human uploads; run `starshot setup --repair`");
  else report(present, key, detail);
}
const old = legacyStarshotDirs().filter(existsSync);
optional(old.length === 0, "Legacy directories", old.length ? `left untouched: ${old.join(", ")}` : "none");
const clipboardEnv = clipboardEnvironment();
const clipboard = clipboardEnv.candidates.find(({ command }) => available(command, ["--help"]));
const installedLinuxClipboard = process.platform === "linux"
  ? ["wl-copy", "xclip", "xsel"].find((command) => available(command, ["--help"]))
  : undefined;
const clipboardDetail = clipboard?.command
  ?? (installedLinuxClipboard && clipboardEnv.session === "none"
    ? `${installedLinuxClipboard} installed; no Wayland or X11 clipboard session detected`
    : "optional: install wl-clipboard, xclip, or xsel");
optional(Boolean(clipboard), "Clipboard", clipboardDetail);
const processor = process.platform === "darwin" ? available("sips", ["--version"]) : available("magick") || available("convert");
optional(processor, "Image previews", processor ? "processor available" : "optional processor missing; originals will be used");
const failedQueue = join(directory, "queue/failed");
const failedCount = existsSync(failedQueue) ? readdirSync(failedQueue).filter((name) => name.endsWith(".json")).length : 0;
report(failedCount === 0, "Failed uploads", failedCount ? String(failedCount) : "none");
if (process.platform === "darwin") {
  const finderInstalled = existsSync(join(process.env["HOME"] ?? "", "Library/Services/Starshot Upload.workflow"));
  optional(finderInstalled, "Finder Quick Action", finderInstalled ? "installed" : "optional: run `starshot install`");
}

const uploadUrl = offline ? "" : resolvedProfileValue("STARSHOT_UPLOAD_URL");
if (!offline && uploadUrl) {
  try {
    const url = new URL(uploadUrl);
    url.pathname = "/api/list";
    url.searchParams.set("limit", "1");
    const token = process.env["STARSHOT_AUTH_TOKEN"] ?? resolvedProfileValue("AUTH_TOKEN");
    if (!token) {
      console.log("− Worker connection — skipped because AUTH_TOKEN is missing");
    } else {
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
      report(response.ok, "Worker connection", `HTTP ${response.status}`);
    }
  } catch (error) {
    report(false, "Worker connection", error instanceof Error ? error.message : String(error));
  }
} else {
  console.log(`− Worker connection — ${offline ? "skipped (--offline)" : "upload URL unavailable"}`);
}

console.log(failures ? `\n${failures} issue${failures === 1 ? "" : "s"} found.` : "\nStarshot is ready.");
process.exitCode = failures ? 1 : 0;

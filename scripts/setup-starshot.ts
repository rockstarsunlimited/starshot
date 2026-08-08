#!/usr/bin/env bun
import { randomBytes } from "node:crypto";
import {
  existsSync,
  chmodSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { starshotConfigDir } from "./platform-paths";
import { normalizeCustomDomain, normalizePublicBaseUrl, type EndpointMode } from "./endpoint-config";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const profilePath =
  process.env["STARSHOT_PROFILE"] ??
  resolve(starshotConfigDir(), "starshot.env");
const wranglerPath = resolve(root, "wrangler.toml");
const localWranglerPath = process.env["STARSHOT_WRANGLER_CONFIG"] ??
  resolve(starshotConfigDir(), "wrangler.toml");
const dryRun = process.env["STARSHOT_SETUP_DRY_RUN"] === "1";
const rl = createInterface(input as NodeJS.ReadableStream, output as NodeJS.WritableStream);

interface RunOptions {
  input?: string;
}

interface LocalWranglerConfig {
  bucketName: string;
  publicBaseUrl: string;
  customDomain: string;
}

interface ProfileConfig {
  publicBaseUrl: string;
  uploadUrl: string;
  agentMaxWidth: string;
  agentQuality: string;
  authToken: string | undefined;
  wranglerProfile: string;
  cloudflareAccountId: string;
  projectId: string;
}

function argValue(name: string): string | undefined {
  const prefix = `${name}=`;
  const direct = process.argv.find((arg) => arg.startsWith(prefix));
  if (direct) return direct.slice(prefix.length);
  const index = process.argv.indexOf(name);
  const next = index >= 0 ? process.argv[index + 1] : undefined;
  return next && !next.startsWith("--") ? next : undefined;
}

function hasArg(name: string): boolean {
  return process.argv.includes(name);
}

async function promptChoice<T extends string>(
  question: string,
  fallback: T,
  choices: readonly T[],
): Promise<T> {
  while (true) {
    const answer = (await prompt(question, fallback)).toLowerCase();
    if (choices.includes(answer as T)) return answer as T;
    console.error(`Choose one of: ${choices.join(", ")}.`);
  }
}

async function prompt(question: string, fallback: string): Promise<string> {
  const suffix = fallback ? ` (${fallback})` : "";
  const answer = await rl.question(`${question}${suffix}: `);
  return answer.trim() || fallback;
}

async function promptBool(question: string, fallback: boolean): Promise<boolean> {
  while (true) {
    const label = fallback ? "Y/n" : "y/N";
    const answer = (await prompt(`${question} [${label}]`, "")).toLowerCase();
    if (!answer) return fallback;
    if (["y", "yes", "true", "1"].includes(answer)) return true;
    if (["n", "no", "false", "0"].includes(answer)) return false;
    console.error("Enter yes or no.");
  }
}

async function promptPublicEndpoint(question: string, fallback: string, mode: EndpointMode): Promise<string> {
  while (true) {
    const value = await prompt(question, fallback);
    try {
      return normalizePublicBaseUrl(value, mode);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      console.error(mode === "custom-domain" ? "Enter a hostname or complete URL." : "Enter a complete http:// or https:// URL.");
    }
  }
}

function envQuote(value: string): string {
  return `"${String(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function validateInteger(name: string, value: string, min: number, max?: number): string {
  const numberValue = Number(value);
  if (!Number.isInteger(numberValue) || numberValue < min || (max !== undefined && numberValue > max)) {
    const range = max === undefined ? `>= ${min}` : `between ${min} and ${max}`;
    console.error(`${name} must be an integer ${range}.`);
    process.exit(1);
  }

  return value;
}

async function promptInteger(question: string, fallback: string, min: number, max?: number): Promise<string> {
  while (true) {
    const value = await prompt(question, fallback);
    const numberValue = Number(value);
    if (Number.isInteger(numberValue) && numberValue >= min && (max === undefined || numberValue <= max)) return value;
    console.error(max === undefined ? `Enter an integer of at least ${min}.` : `Enter an integer from ${min} to ${max}.`);
  }
}

function validateProjectId(value: string): string {
  const normalized = value.toLowerCase().replaceAll(/[^a-z0-9_-]+/g, "-").replaceAll(/^-+|-+$/g, "");
  if (!normalized || normalized.length > 63) {
    console.error("Agent project ID must become a non-empty slug of at most 63 characters.");
    process.exit(1);
  }
  return normalized;
}

function run(command: string, args: string[], options: RunOptions = {}): { status: number | null } {
  if (dryRun) {
    console.log(`[dry-run] ${command} ${args.join(" ")}`);
    return { status: 0 };
  }

  return spawnSync(command, args, {
    cwd: root,
    env: process.env,
    stdio: options.input ? ["pipe", "inherit", "inherit"] : "inherit",
    input: options.input,
  });
}

function promptSecret(question: string): string {
  if (!process.stdin.isTTY) {
    console.error(`${question} is required. Set STARSHOT_AUTH_TOKEN and rerun setup.`);
    process.exit(1);
  }
  const result = process.platform === "win32"
    ? spawnSync("powershell.exe", ["-NoProfile", "-Command", `$value = Read-Host '${question.replaceAll("'", "''")}' -AsSecureString; $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($value); try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }`], { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] })
    : spawnSync("sh", ["-c", `trap 'stty echo' EXIT HUP INT TERM; printf '%s: ' "$1" >&2; stty -echo; IFS= read -r value; status=$?; stty echo; trap - EXIT; printf '\\n' >&2; [ $status -eq 0 ] && printf '%s' "$value"`, "sh", question], { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] });
  const value = result.stdout.trim();
  if (result.status !== 0 || !value) {
    console.error("No token was entered.");
    process.exit(1);
  }
  return value;
}

function deployWorker(): void {
  if (dryRun) {
    console.log("[dry-run] deploy Worker");
    return;
  }
  const result = spawnSync(process.execPath, [resolve(root, "scripts/manage-worker.ts")], {
    cwd: root,
    env: { ...process.env, STARSHOT_MANAGE_COMMAND: "deploy", STARSHOT_WRANGLER_CONFIG: localWranglerPath },
    stdio: "inherit",
  });
  if (result.status !== 0) {
    console.error("Worker deployment failed. Fix the error above, then run `starshot setup --repair`.");
    process.exit(result.status ?? 1);
  }
}

async function verifyWorker(uploadUrl: string, token: string): Promise<void> {
  if (dryRun) {
    console.log(`[dry-run] verify ${uploadUrl}`);
    return;
  }
  const url = new URL("/api/list?limit=1", uploadUrl);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Worker verification failed with HTTP ${response.status}. Run \`starshot doctor\` for details.`);
  }
  console.log("Verified Worker connection.");
}

function wranglerArgs(args: string[], wranglerProfile: string): string[] {
  return wranglerProfile ? ["wrangler", ...args, "--profile", wranglerProfile] : ["wrangler", ...args];
}

function supportsWranglerProfiles(): boolean {
  if (dryRun) return true;
  const result = spawnSync("bunx", ["wrangler", "whoami", "--help"], {
    cwd: root,
    env: process.env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return result.status === 0 && result.stdout.includes("--profile");
}

function commandAvailable(command: string, args: string[]): boolean {
  const result = spawnSync(command, args, { stdio: "ignore" });
  return result.status === 0;
}

function printImageMagickStatus(): void {
  if (process.platform !== "linux") return;
  const hasImageMagick = commandAvailable("magick", ["-version"]) ||
    (commandAvailable("convert", ["-version"]) && commandAvailable("identify", ["-version"]));
  if (hasImageMagick) return;

  console.log("");
  console.log("Optional: install ImageMagick to resize agent previews:");
  console.log("  Debian/Ubuntu: sudo apt-get install imagemagick");
  console.log("  Fedora/RHEL:   sudo dnf install ImageMagick");
  console.log("  Alpine:        sudo apk add imagemagick");
  console.log("  Arch:          sudo pacman -S imagemagick");
  console.log("ImageMagick was not found. Agent previews will remain unprocessed original images until it is installed.");
}

function checkWranglerAuth(wranglerProfile: string, cloudflareAccountId = ""): void {
  console.log("");
  console.log(`Checking Cloudflare authentication${cloudflareAccountId ? ` for account \"${cloudflareAccountId}\"` : ""}...`);
  const whoamiArgs = wranglerArgs(["whoami"], wranglerProfile);
  if (cloudflareAccountId) whoamiArgs.push("--account", cloudflareAccountId);
  const result = run("bunx", whoamiArgs);
  if (result.status === 0) return;

  console.error("");
  console.error("Wrangler could not authenticate with Cloudflare.");
  console.error("On a headless machine, export CLOUDFLARE_API_TOKEN and rerun setup.");
  console.error("For a named login, create it with `bunx wrangler auth create <name>`. ");
  console.error("If the credential has access to multiple accounts, also pass `--cloudflare-account-id <id>`. ");
  process.exit(result.status ?? 1);
}

function wranglerValue(pattern: RegExp, fallback: string): string {
  const sourcePath = existsSync(localWranglerPath) ? localWranglerPath : wranglerPath;
  const match = readFileSync(sourcePath, "utf8").match(pattern);
  return match?.[1] ?? fallback;
}

function writeLocalWranglerConfig({ bucketName, publicBaseUrl, customDomain }: LocalWranglerConfig): void {
  const original = readFileSync(wranglerPath, "utf8");
  let next = original
    .replace(/^PUBLIC_BASE_URL = "([^"]*)"$/m, `PUBLIC_BASE_URL = "${publicBaseUrl}"`)
    .replace(/^bucket_name = "([^"]*)"$/m, `bucket_name = "${bucketName}"`);

  if (customDomain) {
    const routeBlock = `[[routes]]\npattern = "${customDomain}"\ncustom_domain = true`;
    const customDomainRoutePattern =
      /^\[\[routes\]\]\r?\npattern = "([^"]*)"\r?\ncustom_domain = true$/m;
    if (customDomainRoutePattern.test(next)) {
      next = next.replace(
        customDomainRoutePattern,
        routeBlock,
      );
    } else if (!next.includes(routeBlock)) {
      next = `${next.trimEnd()}\n\n${routeBlock}\n`;
    }
  }

  if (dryRun) {
    console.log(`[dry-run] write ${localWranglerPath}`);
    return;
  }

  mkdirSync(dirname(localWranglerPath), { recursive: true });
  writeFileSync(localWranglerPath, next);
}

function writeProfile({
  publicBaseUrl,
  uploadUrl,
  agentMaxWidth,
  agentQuality,
  authToken,
  wranglerProfile,
  cloudflareAccountId,
  projectId,
}: ProfileConfig): void {
  mkdirSync(dirname(profilePath), { recursive: true });
  const lines = [
    `PUBLIC_BASE_URL=${envQuote(publicBaseUrl)}`,
    `STARSHOT_UPLOAD_URL=${envQuote(uploadUrl)}`,
    `STARSHOT_AGENT_MAX_WIDTH=${envQuote(agentMaxWidth)}`,
    `STARSHOT_AGENT_QUALITY=${envQuote(agentQuality)}`,
    `STARSHOT_PROJECT_ID=${envQuote(projectId)}`,
  ];
  if (authToken) lines.push(`AUTH_TOKEN=${envQuote(authToken)}`);
  if (wranglerProfile) lines.push(`STARSHOT_WRANGLER_PROFILE=${envQuote(wranglerProfile)}`);
  if (cloudflareAccountId) lines.push(`CLOUDFLARE_ACCOUNT_ID=${envQuote(cloudflareAccountId)}`);

  if (dryRun) {
    console.log(`[dry-run] write ${profilePath}`);
    return;
  }

  writeFileSync(profilePath, `${lines.join("\n")}\n`);
  chmodSync(profilePath, 0o600);
}

function storeTokenInKeychain(token: string): void {
  const result = run(
    "bunx",
    [
      "varlock",
      "keychain",
      "set",
      "AUTH_TOKEN",
      "--project",
      "starshot",
      "--profile",
      "starshot",
      "--write-to",
      profilePath,
      "--force",
    ],
    { input: `${token}\n` },
  );

  if (result.status !== 0) {
    console.error("Failed to store AUTH_TOKEN in macOS Keychain through Varlock.");
    process.exit(result.status ?? 1);
  }
}

function storeLocalToken(token: string): void {
  if (process.platform === "darwin") {
    storeTokenInKeychain(token);
    storeFinderTokenInKeychain(token);
    console.log("Stored AUTH_TOKEN locally in macOS Keychain.");
  } else {
    console.log(`Stored AUTH_TOKEN in ${profilePath} (permissions: 0600).`);
  }
}

function resolveStoredToken(): string | undefined {
  if (!existsSync(profilePath) || dryRun) return undefined;
  const result = spawnSync(
    "bunx",
    ["varlock", "printenv", "-p", resolve(root, ".env.schema"), "-p", profilePath, "AUTH_TOKEN"],
    { cwd: root, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
  const token = result.status === 0 ? result.stdout.trim() : "";
  return token || undefined;
}

function printWorkerBuildStatus(): void {
  if (dryRun) return;
  if (existsSync(resolve(root, "starshot-prebuilt-worker.marker")) && existsSync(resolve(root, "build/index.js"))) return;
  const result = spawnSync("worker-build", ["--version"], { stdio: "ignore" });
  if (result.status === 0) return;
  console.log("");
  console.log("Before deploying, install worker-build: cargo install --locked worker-build");
  if (process.platform === "linux") {
    console.log("Linux also needs pkg-config and OpenSSL development headers (for example, `sudo apt-get install pkg-config libssl-dev` on Debian/Ubuntu).");
  }
}

function storeFinderTokenInKeychain(token: string): void {
  if (process.platform !== "darwin") return;
  if (dryRun) {
    console.log("[dry-run] store Finder upload credential in macOS Keychain");
    return;
  }
  const result = spawnSync(
    "/usr/bin/security",
    [
      "add-generic-password",
      "-U",
      "-s", "co.rockstarsunlimited.starshot",
      "-a", "finder-upload-token",
      "-T", "/usr/bin/security",
      "-X", Buffer.from(token, "utf8").toString("hex"),
    ],
    { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] },
  );
  if (result.status !== 0) {
    if (result.stderr.trim()) console.error(result.stderr.trim());
    console.error("Failed to store the Finder upload credential in macOS Keychain.");
    process.exit(result.status ?? 1);
  }
}

function putWranglerSecret(token: string, wranglerProfile: string): void {
  const result = run("bunx", wranglerArgs(["secret", "put", "AUTH_TOKEN"], wranglerProfile), {
    input: `${token}\n`,
  });

  if (result.status !== 0) {
    console.error("Failed to set Cloudflare Worker secret AUTH_TOKEN.");
    process.exit(result.status ?? 1);
  }
}

function createR2Bucket(bucketName: string, wranglerProfile: string): void {
  const bucketResult = run("bunx", wranglerArgs(["r2", "bucket", "create", bucketName], wranglerProfile));
  if (bucketResult.status !== 0) {
    console.error(`Failed to create R2 bucket "${bucketName}".`);
    console.error("If it already exists, rerun setup and choose bucket mode \"existing\".");
    process.exit(bucketResult.status ?? 1);
  }
}

function printNextSteps(installedFinderService: boolean): void {
  console.log("");
  console.log("Starshot is ready.");
  console.log("Upload an image: starshot upload ./screenshot.png");
  console.log("Check the installation: starshot doctor");
  if (process.platform === "darwin") {
    console.log(installedFinderService
      ? "Finder Quick Action installed: right-click an image and choose Starshot Upload."
      : "Optional Finder Quick Action: starshot install");
  }
  console.log(`Configuration: ${starshotConfigDir()}`);
}

async function main(): Promise<void> {
  if (!existsSync(wranglerPath)) {
    console.error("wrangler.toml not found. Run setup from the Starshot project root.");
    process.exit(1);
  }

  const advanced = hasArg("--advanced");
  const connectMode = hasArg("--connect");
  const repairMode = hasArg("--repair") || (!connectMode && existsSync(profilePath));
  console.log(connectMode
    ? "Connecting this computer to an existing Starshot installation."
    : repairMode
      ? "Repairing the existing Starshot installation."
      : "Setting up a new Starshot installation.");
  if (advanced) console.log("Advanced setup is enabled.");

  if (advanced) printImageMagickStatus();

  const profileSupport = connectMode ? false : supportsWranglerProfiles();
  const wranglerProfileArg = argValue("--wrangler-profile");
  const requestedWranglerProfile = wranglerProfileArg ?? "";
  if (requestedWranglerProfile && !profileSupport) {
    console.error("This Wrangler version does not support auth profiles. Upgrade Wrangler or use CLOUDFLARE_API_TOKEN.");
    process.exit(1);
  }
  if (advanced && profileSupport && !hasArg("--wrangler-profile") && !process.argv.some((arg) => arg.startsWith("--wrangler-profile="))) {
    console.log("");
    console.log("Available Wrangler authentication profiles:");
    run("bunx", ["wrangler", "auth", "list"]);
  }
  const wranglerProfile = wranglerProfileArg !== undefined
    ? wranglerProfileArg
    : profileSupport
      ? advanced ? await prompt("Wrangler auth profile (leave blank for active/default)", "") : ""
      : "";
  if (!connectMode) checkWranglerAuth(wranglerProfile);
  const cloudflareAccountId = argValue("--cloudflare-account-id") ??
    process.env["CLOUDFLARE_ACCOUNT_ID"] ??
    (advanced ? await prompt("Cloudflare account ID (leave blank if whoami showed only one account)", "") : "");
  if (cloudflareAccountId) process.env["CLOUDFLARE_ACCOUNT_ID"] = cloudflareAccountId;
  if (cloudflareAccountId && !connectMode) checkWranglerAuth(wranglerProfile, cloudflareAccountId);

  const bucketMode = connectMode || hasArg("--skip-bucket")
    ? "skip"
    : argValue("--bucket-mode") ?? (advanced
      ? await promptChoice(
        "R2 bucket mode: create, existing, or skip",
        repairMode || connectMode ? "existing" : "create",
        ["create", "existing", "skip"] as const,
      )
      : repairMode || connectMode ? "existing" : "create");
  const existingBucketName = wranglerValue(/^bucket_name = "([^"]*)"$/m, "starshot-screenshots");
  const bucketName = argValue("--bucket") ??
    (bucketMode === "skip" || !advanced ? existingBucketName : await prompt("R2 bucket name", existingBucketName));
  if (advanced && !argValue("--token-mode")) {
    console.log("");
    console.log("Uploader token choice:");
    console.log("- reuse: use the Worker's existing AUTH_TOKEN so other machines keep working");
    console.log("- generate: create a replacement AUTH_TOKEN; uploading it invalidates existing machines");
  }
  const tokenMode = argValue("--token-mode") ?? (advanced
    ? await promptChoice(
      "Uploader token mode: generate or reuse",
      repairMode || connectMode ? "reuse" : "generate",
      ["generate", "reuse"] as const,
    )
    : repairMode || connectMode ? "reuse" : "generate");
  const environmentToken = process.env["STARSHOT_AUTH_TOKEN"] ?? process.env["AUTH_TOKEN"];
  const storedToken = tokenMode === "reuse" ? resolveStoredToken() : undefined;
  let existingToken = environmentToken ?? storedToken;
  if (storedToken && !environmentToken) {
    console.log(`Reusing AUTH_TOKEN from the existing local profile: ${profilePath}`);
  }
  if (tokenMode === "reuse" && !existingToken) {
    console.log("Cloudflare cannot reveal the existing upload token. Copy it securely from the original computer or secret manager.");
    existingToken = promptSecret("Existing Starshot upload token");
  }
  const secretMode = hasArg("--skip-wrangler-secret")
    ? "skip"
    : argValue("--secret-mode") ?? (advanced
      ? await promptChoice(
        "Worker secret setup: now or skip",
        "now",
        ["now", "skip"] as const,
      )
      : connectMode ? "skip" : "now");
  const endpointMode = hasArg("--no-custom-domain")
    ? "workers-dev"
    : hasArg("--custom-domain") || argValue("--custom-domain")
      ? "custom-domain"
      : argValue("--endpoint-mode") ?? (advanced
        ? await promptChoice(
          "Public endpoint: custom-domain or workers-dev",
          "workers-dev",
          ["custom-domain", "workers-dev"] as const,
        )
        : "workers-dev");
  const existingPublicBaseUrl = existsSync(localWranglerPath) ? wranglerValue(
    /^PUBLIC_BASE_URL = "([^"]*)"$/m,
    endpointMode === "workers-dev"
      ? "https://your-worker.your-subdomain.workers.dev"
      : "https://your-domain.example",
  ) : "";
  const explicitCustomDomain = argValue("--custom-domain");
  const rawPublicBaseUrl = argValue("--public-base-url") ??
    (endpointMode === "custom-domain" ? explicitCustomDomain : undefined);
  let publicBaseUrl: string;
  try {
    publicBaseUrl = rawPublicBaseUrl
      ? normalizePublicBaseUrl(rawPublicBaseUrl, endpointMode as EndpointMode)
      : await promptPublicEndpoint(
        endpointMode === "workers-dev" ? "workers.dev URL" : "Custom domain, for example starshots.example.com",
        existingPublicBaseUrl,
        endpointMode as EndpointMode,
      );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  const inferredCustomDomain = new URL(publicBaseUrl).hostname;
  if (explicitCustomDomain && normalizeCustomDomain(explicitCustomDomain) !== inferredCustomDomain) {
    console.error(`Custom domain ${normalizeCustomDomain(explicitCustomDomain)} does not match public URL ${publicBaseUrl}.`);
    console.error("Provide one domain with `--custom-domain`, or make both endpoint flags refer to the same hostname.");
    process.exit(1);
  }
  const customDomain = endpointMode === "workers-dev" || hasArg("--no-custom-domain")
    ? ""
    : explicitCustomDomain ? normalizeCustomDomain(explicitCustomDomain) : inferredCustomDomain;
  const uploadUrl =
    argValue("--upload-url") ?? `${publicBaseUrl.replace(/\/$/, "")}/upload`;
  const agentMaxWidth = validateInteger(
    "Agent preview max width",
    argValue("--agent-max-width") ?? (advanced ? await promptInteger("Agent preview max width", "1280", 1) : "1280"),
    1,
  );
  const agentQuality = validateInteger(
    "Agent preview JPEG quality",
    argValue("--agent-quality") ?? (advanced ? await promptInteger("Agent preview JPEG quality", "60", 1, 100) : "60"),
    1,
    100,
  );
  const defaultProjectId = validateProjectId(root.split(/[\\/]/).at(-1) ?? "project");
  const projectId = validateProjectId(
    argValue("--project-id") ?? (advanced ? await prompt("Agent project ID", defaultProjectId) : defaultProjectId),
  );
  const installFinderService = process.platform === "darwin" &&
    !hasArg("--skip-finder-service") &&
    (hasArg("--install-finder-service") ||
      await promptBool("Install macOS Finder Quick Action for right-click uploads", true));
  const token = tokenMode === "reuse" ? existingToken! : randomBytes(32).toString("base64url");

  console.log("\nEndpoint configuration:");
  console.log(`  Public URL: ${publicBaseUrl}`);
  console.log(`  Upload URL: ${uploadUrl}`);
  console.log(`  Worker route: ${customDomain || "workers.dev (no custom route)"}`);

  if (advanced && !hasArg("--yes")) {
    console.log("\nReview:");
    console.log(`  Bucket: ${bucketMode} (${bucketName})`);
    console.log(`  Endpoint: ${publicBaseUrl}`);
    console.log(`  Token: ${tokenMode}`);
    console.log(`  Project: ${projectId}`);
    if (!(await promptBool("Apply this configuration", true))) {
      console.log("No changes were made.");
      return;
    }
  }

  writeLocalWranglerConfig({ bucketName, publicBaseUrl, customDomain });
  writeProfile({
    publicBaseUrl,
    uploadUrl,
    agentMaxWidth,
    agentQuality,
    authToken: process.platform === "darwin" ? undefined : token,
    wranglerProfile,
    cloudflareAccountId,
    projectId,
  });
  storeLocalToken(token);

  if (bucketMode === "create") {
    createR2Bucket(bucketName, wranglerProfile);
  } else if (bucketMode === "existing") {
    console.log(`Using existing R2 bucket "${bucketName}".`);
  } else {
    console.log("Skipping R2 bucket creation.");
  }

  const shouldDeploy = !connectMode && !hasArg("--skip-deploy");
  if (shouldDeploy) deployWorker();

  if (secretMode === "now") {
    putWranglerSecret(token, wranglerProfile);
  } else {
    console.log("Skipping Worker secret upload.");
    if (tokenMode === "reuse") {
      console.log("The existing Worker AUTH_TOKEN remains valid for this and previously configured machines.");
    } else {
      console.log(
        `After the Worker exists, upload the same local token with: bunx varlock printenv -p .env.schema -p ${JSON.stringify(profilePath)} AUTH_TOKEN | ${cloudflareAccountId ? `CLOUDFLARE_ACCOUNT_ID=${JSON.stringify(cloudflareAccountId)} ` : ""}bunx wrangler secret put AUTH_TOKEN`,
      );
    }
  }

  if (shouldDeploy || connectMode) await verifyWorker(uploadUrl, token);

  if (installFinderService) {
    const installResult = run("sh", [resolve(root, "scripts/install-macos-finder-service.sh")]);
    if (installResult.status !== 0) {
      process.exit(installResult.status ?? 1);
    }
  }

  console.log("Starshot setup complete.");
  console.log(`Profile: ${profilePath}`);
  printWorkerBuildStatus();
  printNextSteps(installFinderService);
}

try {
  await main();
} finally {
  rl.close();
}

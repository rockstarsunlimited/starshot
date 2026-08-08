import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const temporaryDirectories: string[] = [];
function temporaryHome(): string {
  const path = mkdtempSync(join(tmpdir(), "starshot-cli-test-"));
  temporaryDirectories.push(path);
  return path;
}
afterEach(() => temporaryDirectories.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true })));

function run(args: string[], env: Record<string, string> = {}, input?: string): { stdout: string; stderr: string; exitCode: number } {
  const result = Bun.spawnSync([process.execPath, resolve(root, "bin/starshot.ts"), ...args], {
    cwd: root,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
    stdin: input === undefined ? "ignore" : Buffer.from(input),
  });
  return { stdout: result.stdout.toString(), stderr: result.stderr.toString(), exitCode: result.exitCode };
}

describe("CLI discovery", () => {
  test("shows the simplified command surface", () => {
    const result = run(["--help"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("starshot upload <image>");
    expect(result.stdout).toContain("starshot doctor");
  });

  test("shows command help without running setup", () => {
    const result = run(["setup", "--help"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("--connect|--repair");
    expect(result.stdout).not.toContain("Checking Cloudflare");
  });

  test("prints the installed version", () => {
    expect(run(["--version"]).stdout.trim()).toBe("starshot 0.4.4");
  });

  test("rejects Finder commands outside macOS", () => {
    if (process.platform === "darwin") return;
    const home = temporaryHome();
    const result = run(["finder-auth"], { HOME: home });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("only available on macOS");
  });
});

describe("configuration UX", () => {
  test("automatically migrates a legacy profile before running commands", () => {
    const home = temporaryHome();
    mkdirSync(join(home, ".config/starshot"), { recursive: true });
    writeFileSync(join(home, ".config/starshot/starshot.env"), 'AUTH_TOKEN="secret"\n');
    const result = run(["config", "show"], { HOME: home });
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("Moved Starshot data");
    expect(result.stdout).toContain("AUTH_TOKEN=<redacted>");
  });

  test("reports conflicting legacy profiles without moving either one", () => {
    const home = temporaryHome();
    mkdirSync(join(home, ".config/starshot"), { recursive: true });
    mkdirSync(join(home, "Library/Application Support/Starshot"), { recursive: true });
    writeFileSync(join(home, ".config/starshot/starshot.env"), "first");
    writeFileSync(join(home, "Library/Application Support/Starshot/starshot.env"), "second");
    const result = run(["config", "show"], { HOME: home });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Conflicting legacy Starshot files");
    expect(result.stderr).toContain("starshot config migrate");
  });

  test("migration picker resolves conflicting profiles without shell quoting", () => {
    const home = temporaryHome();
    mkdirSync(join(home, ".config/starshot"), { recursive: true });
    mkdirSync(join(home, "Library/Application Support/Starshot"), { recursive: true });
    writeFileSync(join(home, ".config/starshot/starshot.env"), "linux");
    writeFileSync(join(home, "Library/Application Support/Starshot/starshot.env"), "macos");
    const result = run(["config", "migrate"], { HOME: home }, "2\n");
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Choose the Starshot data to keep");
    expect(result.stdout).toContain("Moved");
    expect(readFileSync(join(home, ".starshot/starshot.env"), "utf8")).toBe("macos");
  });

  test("reconstructs an unquoted path split after --from", () => {
    const home = temporaryHome();
    mkdirSync(join(home, ".config/starshot"), { recursive: true });
    mkdirSync(join(home, "Library/Application Support/Starshot"), { recursive: true });
    writeFileSync(join(home, ".config/starshot/starshot.env"), "linux");
    writeFileSync(join(home, "Library/Application Support/Starshot/starshot.env"), "macos");
    const result = run([
      "config", "migrate", "--from", join(home, "Library/Application"), "Support/Starshot",
    ], { HOME: home });
    expect(result.exitCode).toBe(0);
    expect(readFileSync(join(home, ".starshot/starshot.env"), "utf8")).toBe("macos");
  });

  test("can replace an incomplete current home and preserves a backup", () => {
    const home = temporaryHome();
    mkdirSync(join(home, ".starshot"));
    mkdirSync(join(home, ".config/starshot"), { recursive: true });
    writeFileSync(join(home, ".starshot/starshot.env"), 'STARSHOT_UPLOAD_URL="https://example.test/upload"\n');
    writeFileSync(join(home, ".config/starshot/starshot.env"), [
      'STARSHOT_UPLOAD_URL="https://example.test/upload"',
      'STARSHOT_PROJECT_ID="dev"',
      'AUTH_TOKEN="valid"',
    ].join("\n"));
    const result = run(["config", "migrate"], { HOME: home }, "2\n");
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("recommended");
    expect(result.stdout).toContain("Previous data was backed up");
    expect(readFileSync(join(home, ".starshot/starshot.env"), "utf8")).toContain('AUTH_TOKEN="valid"');
    expect(readdirSync(home).some((name) => name.startsWith(".starshot.backup-"))).toBeTrue();
  });

  test("shows configuration with credentials redacted", () => {
    const home = temporaryHome();
    mkdirSync(join(home, ".starshot"));
    writeFileSync(join(home, ".starshot/starshot.env"), 'AUTH_TOKEN="secret"\nSTARSHOT_UPLOAD_URL="https://example.test/upload"\n');
    const result = run(["config", "show"], { HOME: home });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("AUTH_TOKEN=<redacted>");
    expect(result.stdout).not.toContain("secret");
  });

  test("doctor distinguishes required checks from optional enhancements", () => {
    const home = temporaryHome();
    const directory = join(home, ".starshot");
    mkdirSync(directory);
    writeFileSync(join(directory, "starshot.env"), [
      'AUTH_TOKEN="secret"',
      'STARSHOT_UPLOAD_URL="https://example.test/upload"',
      'STARSHOT_PROJECT_ID="test"',
    ].join("\n"));
    writeFileSync(join(directory, "wrangler.toml"), 'name = "starshot"\n');
    const result = Bun.spawnSync([process.execPath, resolve(root, "scripts/doctor-starshot.ts"), "--offline"], {
      cwd: root,
      env: { ...process.env, HOME: home },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain("Starshot is ready.");
    expect(result.stdout.toString()).toContain("Worker connection — skipped");
  });

  test("doctor skips the network check when the token is missing", () => {
    const home = temporaryHome();
    const directory = join(home, ".starshot");
    mkdirSync(directory);
    writeFileSync(join(directory, "starshot.env"), [
      'STARSHOT_UPLOAD_URL="http://127.0.0.1:1/upload"',
      'STARSHOT_PROJECT_ID="test"',
    ].join("\n"));
    writeFileSync(join(directory, "wrangler.toml"), 'name = "starshot"\n');
    const result = Bun.spawnSync([process.execPath, resolve(root, "scripts/doctor-starshot.ts")], {
      cwd: root,
      env: { ...process.env, HOME: home },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toContain("skipped because AUTH_TOKEN is missing");
    expect(result.stdout.toString()).not.toContain("HTTP 401");
  });

  test("runs fresh setup with opinionated defaults and no infrastructure prompts", () => {
    const home = temporaryHome();
    const result = run([
      "setup", "--public-base-url", "https://starshot.example.workers.dev", "--skip-finder-service",
    ], {
      HOME: home,
      CLOUDFLARE_ACCOUNT_ID: "test-account",
      STARSHOT_SETUP_DRY_RUN: "1",
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Setting up a new Starshot installation.");
    expect(result.stdout).toContain("[dry-run] bunx wrangler r2 bucket create starshot-screenshots");
    expect(result.stdout).toContain("[dry-run] deploy Worker");
    expect(result.stdout).toContain("Starshot is ready.");
    expect(result.stdout).not.toContain("R2 bucket mode:");
    expect(result.stdout).not.toContain("Agent preview JPEG quality:");
  });

  test("connect mode avoids Cloudflare deployment and reuses a supplied token", () => {
    const home = temporaryHome();
    const result = run([
      "setup", "--connect", "--public-base-url", "https://starshot.example.workers.dev", "--skip-finder-service",
    ], {
      HOME: home,
      STARSHOT_AUTH_TOKEN: "existing-token",
      STARSHOT_SETUP_DRY_RUN: "1",
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Connecting this computer");
    expect(result.stdout).not.toContain("Checking Cloudflare authentication");
    expect(result.stdout).not.toContain("deploy Worker");
    expect(result.stdout).toContain("[dry-run] verify");
  });

  test("configures a custom domain from one hostname input", () => {
    const home = temporaryHome();
    const result = run([
      "setup", "--custom-domain", "starshots.sddn.me", "--skip-finder-service",
    ], {
      HOME: home,
      CLOUDFLARE_ACCOUNT_ID: "test-account",
      STARSHOT_SETUP_DRY_RUN: "1",
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Public URL: https://starshots.sddn.me");
    expect(result.stdout).toContain("Upload URL: https://starshots.sddn.me/upload");
    expect(result.stdout).toContain("Worker route: starshots.sddn.me");
  });

  test("rejects contradictory custom-domain inputs before deployment", () => {
    const home = temporaryHome();
    const result = run([
      "setup", "--custom-domain", "one.example.com", "--public-base-url", "https://two.example.com",
      "--skip-finder-service",
    ], {
      HOME: home,
      CLOUDFLARE_ACCOUNT_ID: "test-account",
      STARSHOT_SETUP_DRY_RUN: "1",
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("does not match public URL");
    expect(result.stdout).not.toContain("deploy Worker");
  });
});

import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyStarshotDirs, migrateLegacyStarshotHome, starshotHome } from "../scripts/platform-paths";

const temporaryDirectories: string[] = [];
function temporaryHome(): string {
  const path = mkdtempSync(join(tmpdir(), "starshot-path-test-"));
  temporaryDirectories.push(path);
  return path;
}
afterEach(() => temporaryDirectories.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true })));

describe("cross-platform Starshot home", () => {
  test.each(["darwin", "linux", "win32"] as NodeJS.Platform[])("uses ~/.starshot on %s", (platform) => {
    expect(starshotHome({ platform, home: "/users/jamie", env: {} })).toBe("/users/jamie/.starshot");
  });

  test("lists the former macOS location", () => {
    expect(legacyStarshotDirs({ platform: "darwin", home: "/Users/jamie", env: {} }))
      .toContain("/Users/jamie/Library/Application Support/Starshot");
  });

  test("moves a single legacy directory without changing its files", () => {
    const home = temporaryHome();
    const legacy = join(home, ".config/starshot");
    mkdirSync(legacy, { recursive: true });
    writeFileSync(join(legacy, "starshot.env"), "AUTH_TOKEN=secret\n", { mode: 0o600 });

    const result = migrateLegacyStarshotHome({ platform: "linux", home, env: {} });

    expect(result).toEqual({ destination: join(home, ".starshot"), source: legacy, migrated: true });
    expect(readFileSync(join(home, ".starshot/starshot.env"), "utf8")).toBe("AUTH_TOKEN=secret\n");
    expect(existsSync(legacy)).toBeFalse();
  });

  test("does not overwrite an existing ~/.starshot", () => {
    const home = temporaryHome();
    mkdirSync(join(home, ".starshot"));
    writeFileSync(join(home, ".starshot/current"), "keep");
    mkdirSync(join(home, ".config/starshot"), { recursive: true });
    writeFileSync(join(home, ".config/starshot/old"), "old");

    expect(migrateLegacyStarshotHome({ platform: "linux", home, env: {} }).migrated).toBeFalse();
    expect(readFileSync(join(home, ".starshot/current"), "utf8")).toBe("keep");
  });

  test("refuses to choose between conflicting legacy directories", () => {
    const home = temporaryHome();
    mkdirSync(join(home, ".config/starshot"), { recursive: true });
    mkdirSync(join(home, ".local/state/starshot"), { recursive: true });
    writeFileSync(join(home, ".config/starshot/starshot.env"), "first");
    writeFileSync(join(home, ".local/state/starshot/starshot.env"), "second");

    expect(() => migrateLegacyStarshotHome({ platform: "linux", home, env: {} }))
      .toThrow("Conflicting legacy Starshot files");
    expect(existsSync(join(home, ".starshot"))).toBeFalse();
  });

  test("merges non-conflicting legacy config and state", () => {
    const home = temporaryHome();
    mkdirSync(join(home, ".config/starshot"), { recursive: true });
    mkdirSync(join(home, ".local/state/starshot/queue"), { recursive: true });
    writeFileSync(join(home, ".config/starshot/starshot.env"), "config");
    writeFileSync(join(home, ".local/state/starshot/queue/item.json"), "{}");

    expect(migrateLegacyStarshotHome({ platform: "linux", home, env: {} }).migrated).toBeTrue();
    expect(readFileSync(join(home, ".starshot/starshot.env"), "utf8")).toBe("config");
    expect(readFileSync(join(home, ".starshot/queue/item.json"), "utf8")).toBe("{}");
  });

  test("allows an explicit source when legacy files conflict", () => {
    const home = temporaryHome();
    const selected = join(home, ".config/starshot");
    mkdirSync(selected, { recursive: true });
    mkdirSync(join(home, "Library/Application Support/Starshot"), { recursive: true });
    writeFileSync(join(selected, "starshot.env"), "selected");
    writeFileSync(join(home, "Library/Application Support/Starshot/starshot.env"), "other");

    migrateLegacyStarshotHome({ platform: "linux", home, env: {} }, selected);
    expect(readFileSync(join(home, ".starshot/starshot.env"), "utf8")).toBe("selected");
    expect(existsSync(join(home, "Library/Application Support/Starshot/starshot.env"))).toBeTrue();
  });

  test("refuses an arbitrary explicit migration source", () => {
    const home = temporaryHome();
    const arbitrary = join(home, "Documents");
    mkdirSync(arbitrary);
    writeFileSync(join(arbitrary, "file"), "do not move");
    expect(() => migrateLegacyStarshotHome({ platform: "linux", home, env: {} }, arbitrary))
      .toThrow("Refusing to migrate an unknown directory");
  });
});

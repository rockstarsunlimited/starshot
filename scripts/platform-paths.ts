import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface PathContext {
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
}

export interface MigrationResult {
  destination: string;
  source?: string;
  migrated: boolean;
}

export interface ReplacementResult {
  destination: string;
  source: string;
  backup: string;
}

function context(options: PathContext = {}): Required<PathContext> {
  return {
    platform: options.platform ?? process.platform,
    home: options.home ?? homedir(),
    env: options.env ?? process.env,
  };
}

export function starshotConfigDir(_platform: NodeJS.Platform = process.platform): string {
  return join(homedir(), ".starshot");
}

export function starshotStateDir(_platform: NodeJS.Platform = process.platform): string {
  return join(homedir(), ".starshot");
}

export function starshotHome(options: PathContext = {}): string {
  return join(context(options).home, ".starshot");
}

export function legacyStarshotDirs(options: PathContext = {}): string[] {
  const { platform, home, env } = context(options);
  const platformPaths: Record<NodeJS.Platform, string[]> = {
    darwin: [join(home, "Library/Application Support/Starshot")],
    win32: [
      join(env["APPDATA"] ?? join(home, "AppData/Roaming"), "Starshot"),
      join(env["LOCALAPPDATA"] ?? join(home, "AppData/Local"), "Starshot"),
    ],
    linux: [
      join(env["XDG_CONFIG_HOME"] ?? join(home, ".config"), "starshot"),
      join(env["XDG_STATE_HOME"] ?? join(home, ".local/state"), "starshot"),
    ],
  } as Record<NodeJS.Platform, string[]>;
  const paths = [
    ...(platformPaths[platform] ?? []),
    ...platformPaths.darwin,
    ...platformPaths.linux,
    ...platformPaths.win32,
  ];
  return [...new Set(paths)].filter((path) => path !== starshotHome(options));
}

function directoryHasEntries(path: string): boolean {
  return existsSync(path) && readdirSync(path).length > 0;
}

function filesBelow(directory: string, relative = ""): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (const entry of readdirSync(join(directory, relative), { withFileTypes: true })) {
    const child = join(relative, entry.name);
    if (entry.isDirectory()) {
      for (const [path, contents] of filesBelow(directory, child)) files.set(path, contents);
    } else if (entry.isFile()) {
      files.set(child, readFileSync(join(directory, child)));
    }
  }
  return files;
}

export function migrateLegacyStarshotHome(options: PathContext = {}, selectedSource?: string): MigrationResult {
  const destination = starshotHome(options);
  if (directoryHasEntries(destination)) return { destination, migrated: false };

  const legacySources = legacyStarshotDirs(options);
  if (selectedSource && !legacySources.includes(selectedSource)) {
    throw new Error(`Refusing to migrate an unknown directory: ${selectedSource}`);
  }
  const sources = selectedSource ? [selectedSource].filter(directoryHasEntries) : legacySources.filter(directoryHasEntries);
  if (sources.length === 0) {
    mkdirSync(destination, { recursive: true, mode: 0o700 });
    return { destination, migrated: false };
  }
  const seen = new Map<string, { source: string; contents: Buffer }>();
  for (const source of sources) {
    for (const [path, contents] of filesBelow(source)) {
      const previous = seen.get(path);
      if (previous && !previous.contents.equals(contents)) {
        throw new Error(
          `Conflicting legacy Starshot files were found:\n  ${join(previous.source, path)}\n  ${join(source, path)}\n` +
          "Nothing was moved. Run `starshot config migrate` and choose the data to keep.",
        );
      }
      seen.set(path, { source, contents });
    }
  }

  const source = sources[0]!;
  if (existsSync(destination)) rmSync(destination, { recursive: true });
  if (sources.length === 1) {
    try {
      renameSync(source, destination);
    } catch {
      const staging = `${destination}.migration-${process.pid}`;
      rmSync(staging, { recursive: true, force: true });
      try {
        mkdirSync(staging, { recursive: true, mode: 0o700 });
        cpSync(source, staging, { recursive: true, errorOnExist: true });
        renameSync(staging, destination);
        rmSync(source, { recursive: true });
      } catch (error) {
        rmSync(staging, { recursive: true, force: true });
        throw error;
      }
    }
  } else {
    const staging = `${destination}.migration-${process.pid}`;
    rmSync(staging, { recursive: true, force: true });
    try {
      mkdirSync(staging, { recursive: true, mode: 0o700 });
      for (const legacy of sources) cpSync(legacy, staging, { recursive: true, force: false, errorOnExist: false });
      renameSync(staging, destination);
      for (const legacy of sources) rmSync(legacy, { recursive: true });
    } catch (error) {
      rmSync(staging, { recursive: true, force: true });
      throw error;
    }
  }
  chmodSync(destination, 0o700);
  return { destination, source: sources.join(", "), migrated: true };
}

export function replaceStarshotHome(source: string, options: PathContext = {}): ReplacementResult {
  const destination = starshotHome(options);
  if (!legacyStarshotDirs(options).includes(source) || !directoryHasEntries(source)) {
    throw new Error(`Refusing to replace Starshot home from an unknown directory: ${source}`);
  }
  if (!directoryHasEntries(destination)) throw new Error(`Current Starshot home is empty: ${destination}`);

  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const backup = `${destination}.backup-${stamp}`;
  renameSync(destination, backup);
  try {
    try {
      renameSync(source, destination);
    } catch {
      cpSync(source, destination, { recursive: true, errorOnExist: true });
      rmSync(source, { recursive: true });
    }
    chmodSync(destination, 0o700);
    return { destination, source, backup };
  } catch (error) {
    rmSync(destination, { recursive: true, force: true });
    renameSync(backup, destination);
    throw error;
  }
}

# Starshot

Starshot turns screenshot files into shareable URLs for people, local agents, and browser automation. It creates lightweight agent previews when possible, uploads images to Cloudflare R2 through a Worker, and keeps credentials and deployment configuration outside the checkout.

## Install

### macOS (Homebrew)

```sh
brew install rockstarsunlimited/starshot/starshot
starshot setup
```

Using the fully qualified formula trusts Starshot without trusting every formula or
command the third-party tap may contain in the future. If you administer or
intentionally trust the entire tap, you can instead run:

```sh
brew tap rockstarsunlimited/starshot
brew trust --tap rockstarsunlimited/starshot
brew install starshot
```

Upgrade with `brew update && brew upgrade rockstarsunlimited/starshot/starshot`.
Run `starshot install` afterward to refresh the optional Finder Quick Action.

### Linux x86_64

Install [Bun](https://bun.sh), then:

```sh
curl -fsSLo /tmp/install-starshot.sh https://raw.githubusercontent.com/rockstarsunlimited/starshot/v0.4.4/scripts/install-linux.sh
less /tmp/install-starshot.sh
STARSHOT_VERSION=0.4.4 sh /tmp/install-starshot.sh
starshot setup
```

The versioned URL pins the bootstrap script; `STARSHOT_VERSION` pins the archive it downloads. Inspect the script before running it and compare release asset digests on the [GitHub release](https://github.com/rockstarsunlimited/starshot/releases/tag/v0.4.4). The default locations are `~/.local/lib/starshot` and `~/.local/bin`; override them with `STARSHOT_INSTALL_DIR` and `STARSHOT_BIN_DIR`.

ImageMagick is an optional runtime dependency for prebuilt Linux releases. Without it, Starshot remains fully usable but sends original, unprocessed images as agent previews. Install it separately to enable resized JPEG previews:

```text
Debian/Ubuntu: sudo apt-get install imagemagick
Fedora/RHEL:   sudo dnf install ImageMagick
Alpine:        sudo apk add imagemagick
Arch:          sudo pacman -S imagemagick
```

### Windows x86_64

Install [Bun](https://bun.sh), then run in PowerShell:

```powershell
$installer = "$env:TEMP\install-starshot.ps1"
irm https://raw.githubusercontent.com/rockstarsunlimited/starshot/v0.4.4/scripts/install-windows.ps1 -OutFile $installer
notepad $installer
$env:STARSHOT_VERSION = "0.4.4"
& $installer
```

The versioned URL and `STARSHOT_VERSION` pin both downloads; inspect the script and compare asset digests on the [GitHub release](https://github.com/rockstarsunlimited/starshot/releases/tag/v0.4.4) before running it. Open a new terminal and run `starshot setup`. The installer uses `%LOCALAPPDATA%\Programs\Starshot` and adds Starshot to the user PATH.

### From source

```sh
git clone git@github.com:rockstarsunlimited/starshot.git
cd starshot
bun install
rustup target add wasm32-unknown-unknown
cargo install --locked worker-build
bun run setup
```

Building `worker-build` may require OpenSSL development packages: `pkg-config libssl-dev` on Debian/Ubuntu, `pkgconf-pkg-config openssl-devel` on Fedora/RHEL, or `pkgconf openssl-dev` on Alpine.

## Configure

`starshot setup` creates the R2 bucket, deploys the Worker, stores its upload token,
and verifies the connection. A fresh setup only asks for the public `workers.dev`
URL and, on macOS, whether to install the Finder Quick Action.

Configuration is per user, survives upgrades, and is stored in `~/.starshot` on
macOS, Linux, and Windows.

### Upgrade and migrate existing configuration

Starshot v0.4.0 and later replaced the old platform-specific locations with
`~/.starshot`. Existing data may be found in locations including:

- macOS: `~/Library/Application Support/Starshot`
- Linux: `~/.config/starshot` and `~/.local/state/starshot`
- Windows: `%APPDATA%\Starshot` and `%LOCALAPPDATA%\Starshot`

The installer and normal CLI commands automatically move a single unambiguous
legacy configuration. Nothing is deleted when multiple candidates contain
conflicting files. Resolve that case interactively:

```sh
starshot config migrate
```

The picker shows whether each candidate contains an upload token and project ID,
marks the most complete candidate as recommended, and uses it when you press
Enter. If `~/.starshot` already exists and you select a legacy candidate, the
current directory is preserved as `~/.starshot.backup-<timestamp>` before it is
replaced.

For scripts, or to choose a known legacy directory directly, quote paths that
contain spaces:

```sh
starshot config migrate --from "$HOME/Library/Application Support/Starshot"
starshot config migrate --from "$HOME/.config/starshot"
```

After migration, verify the selected credentials and Worker connection:

```sh
starshot config path
starshot config show
starshot doctor
```

`starshot config show` redacts credentials. Starshot leaves unselected legacy
directories in place; remove them only after checking that uploads work.

The profile is loaded automatically by all CLI commands. Inspect it safely or check
the whole installation with:

```sh
starshot config show
starshot doctor
```

To connect another computer, run the command below. Starshot securely prompts for
the existing upload token; Cloudflare cannot reveal that secret after it is stored.

```sh
starshot setup --connect
```

For headless Cloudflare access, set `CLOUDFLARE_API_TOKEN`. Wrangler authentication profiles are supported with `--wrangler-profile <name>`; use `--cloudflare-account-id <id>` when a login can access multiple accounts.

Use `starshot setup --repair` to redeploy an existing installation. Infrastructure
choices are available through `starshot setup --advanced`; common automation flags
include:

```text
--bucket-mode create|existing|skip    --bucket <name>
--token-mode generate|reuse          --secret-mode now|skip
--endpoint-mode custom-domain|workers-dev
--custom-domain <hostname>           --public-base-url <url>
--project-id <slug>                  --cloudflare-account-id <id>
--agent-max-width <pixels>           --agent-quality <1-100>
--install-finder-service             --skip-finder-service
```

## Use

| Command | Result |
| --- | --- |
| `starshot upload image.png` | Upload an image for people and print its URL |
| `starshot history` | List recent human uploads |
| `starshot history --copy` | Copy recent upload URLs with the platform clipboard |
| `starshot doctor` | Verify configuration, credentials, Worker connectivity, and optional integrations |
| `starshot config show` | Show configuration with credentials redacted |
| `starshot agent-file image.png --format path` | Create an agent preview and print its path |
| `starshot agent-file image.png --format url` | Create and upload an agent preview, then print its URL |
| `starshot agent` | Process the newest image in the configured screenshot directory |
| `starshot history --since 1h --scope agents` | List recent agent uploads for this project |

Agent output formats are `path`, `url`, `env`, and `json`. `--upload` uploads when using a non-URL format.

R2 objects are separated into `humans/` and `agents/<project-id>/` prefixes, making it possible to apply different lifecycle policies. Project IDs organize uploads and filter listings; they are not an authorization boundary. Use separate Workers, tokens, and buckets when projects require hard data isolation.

### Agent previews

- macOS uses the built-in `sips` command.
- Linux and Windows use ImageMagick when `magick`, or legacy `convert` plus `identify`, is installed.
- If no compatible processor exists, Starshot returns or uploads the original image without resizing instead of failing.

PNG and JPEG dimensions remain available in fallback output. Formats that cannot be inspected without a processor may report empty dimensions. The returned `mime` and `previewMime` always describe the actual file.

### Finder Quick Action

On macOS, `starshot setup` can install **Starshot Upload** for right-click uploads. Install or refresh it manually with `starshot install`. Existing installations that need to reauthorize its Keychain credential can run:

```sh
starshot finder-auth
```

The action uploads selected files under `humans/` and copies the resulting URL. It does not watch folders or change macOS screenshot settings.

## Develop

Run the Worker locally with `bun run dev`. Before opening a pull request, run:

```sh
bun run typecheck
bun run scan
cargo fmt --check
cargo test
cargo clippy --all-targets --target wasm32-unknown-unknown -- -D warnings
cargo check --target wasm32-unknown-unknown
worker-build --release
```

## Release

Pushing a `vX.Y.Z` tag builds the Linux, Windows, and macOS archives, generates the
Homebrew formula, and creates the GitHub release. Copy the generated `starshot.rb`
release asset to the `rockstarsunlimited/homebrew-starshot` tap.

Starshot is MIT licensed. Fixes and focused pull requests are welcome.

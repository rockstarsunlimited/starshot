# Starshot

Starshot is a tiny screenshot transport tool for humans, local agents, and browser automation. It accepts screenshot files, creates lightweight previews when useful, uploads to Cloudflare R2, and gives you terminal-friendly URLs.

This is an exploration around providing a cleaner, more minimal way to work with agents. Screenshots are extremely valuable context for agents when they need to understand UI state, debug failures, or fix visual issues without a heavy workflow.

Free to use, fork, and modify. PRs for features and fixes are welcome; credit is appreciated.

## Setup

### Homebrew (recommended on macOS)

```sh
brew tap rockstarsunlimited/starshot
brew install starshot
starshot setup
```

Homebrew installs `starshot` at a stable path (`/opt/homebrew/bin/starshot` on Apple Silicon or `/usr/local/bin/starshot` on Intel). When setup installs the **Starshot Upload** Finder Quick Action, the workflow calls that stable executable instead of a source checkout. Configuration lives in `~/Library/Application Support/Starshot/starshot.env`, outside the Homebrew Cellar, so it survives upgrades.

Update Starshot and refresh the Finder action with:

```sh
brew update
brew upgrade starshot
starshot install
```

### From source

```sh
git clone git@github.com:rockstarsunlimited/starshot.git
cd starshot
rustup target add wasm32-unknown-unknown
cargo install --locked worker-build
bun install
```

On Debian/Ubuntu, installing `worker-build` may first require `sudo apt-get install pkg-config libssl-dev`. Fedora/RHEL uses `sudo dnf install pkgconf-pkg-config openssl-devel`; Alpine uses `sudo apk add pkgconf openssl-dev`.

### Prebuilt Linux release

On Linux x86_64 with Bun installed, install the latest release without compiling Rust or the Worker:

```sh
curl -fsSL https://raw.githubusercontent.com/rockstarsunlimited/starshot/main/scripts/install-linux.sh | sh
starshot setup
```

The installer uses `~/.local/lib/starshot` and links commands into `~/.local/bin` by default. Override these with `STARSHOT_INSTALL_DIR` and `STARSHOT_BIN_DIR`. Pin a release with `STARSHOT_VERSION=0.2.8`.

### Prebuilt Windows release

On Windows x86_64 with Bun installed, run in PowerShell:

```powershell
irm https://raw.githubusercontent.com/rockstarsunlimited/starshot/main/scripts/install-windows.ps1 | iex
```

The installer places Starshot under `%LOCALAPPDATA%\Programs\Starshot`, adds it to your user PATH, and includes the native uploader and prebuilt Worker. Open a new terminal, then run `starshot setup`.

Run setup:

```sh
bun run setup
```

Setup asks whether to create a new R2 bucket or use an existing one, whether public links should use a custom domain or the `workers.dev` URL, and whether to generate or reuse an upload token. On macOS it stores the token through Varlock/macOS Keychain and writes configuration under `~/Library/Application Support/Starshot`. On Linux it writes configuration under `${XDG_CONFIG_HOME:-$HOME/.config}/starshot`; the profile includes the token and is restricted to mode `0600`. Worker deployment settings are written alongside the profile.

When connecting another machine to an existing Worker, reuse its existing upload token so the first machine keeps working. Cloudflare does not allow Worker secrets to be read back, so obtain the token from the original machine or your secret manager, then run:

```sh
read -rsp "Existing Starshot token: " STARSHOT_AUTH_TOKEN; export STARSHOT_AUTH_TOKEN; echo
bun run setup --token-mode reuse --secret-mode skip
unset STARSHOT_AUTH_TOKEN
```

Choosing `generate` and uploading the new secret replaces the Worker's single `AUTH_TOKEN`, invalidating clients that still use the old token.

When `reuse` is selected, setup first checks `STARSHOT_AUTH_TOKEN`/`AUTH_TOKEN`, then tries the existing local Starshot profile. A new machine still needs the token transferred securely from the original machine or a secret manager because Cloudflare Worker secrets cannot be read back.

`PUBLIC_BASE_URL` controls the URLs Starshot prints. If you choose `workers-dev`, paste the production Worker URL, for example `https://starshot.example.workers.dev`. If you choose `custom-domain`, setup writes a `[[routes]]` Custom Domain entry to the persistent Worker config; `starshot deploy` will attach that domain. Configuration stays outside both the source checkout and Homebrew Cellar. You can also add a domain in the Cloudflare dashboard under Workers & Pages > your Worker > Domains.

If you choose `Worker secret setup: skip`, deploy or create the Worker first, then upload the same token later with:

```sh
bunx varlock printenv -p .env.schema -p "$HOME/Library/Application Support/Starshot/starshot.env" AUTH_TOKEN | bunx wrangler secret put AUTH_TOKEN
```

If the Worker already exists and you want setup to upload the secret immediately, choose `Worker secret setup: now`.

Headless Linux setup works interactively or entirely with flags, for example:

```sh
bun run setup --bucket-mode existing --bucket starshots --secret-mode now \
  --endpoint-mode custom-domain --custom-domain starshots.example.com \
  --public-base-url https://starshots.example.com
```

Before changing Cloudflare resources, setup runs `wrangler whoami`. When the installed Wrangler supports authentication profiles, setup lists them and lets you select one with `--wrangler-profile <name>`; it saves that choice for later commands. If the login can access multiple Cloudflare accounts, pair it with `--cloudflare-account-id <id>`. On a headless machine or with an older Wrangler, set `CLOUDFLARE_API_TOKEN` in the environment instead. API tokens take precedence over profiles and are never copied into Starshot config.

Configuration is per user, not per checkout. On Linux, `bun run setup` writes `~/.config/starshot/starshot.env` and `~/.config/starshot/wrangler.toml`; a shared checkout does not need `.varlock/profiles/starshot.env` or `wrangler.local.toml`. Both `bun run config:check` and `bun run starshot config:check` resolve the same platform-specific configuration.

Setup configures explicit file uploads and agent previews. It does not install an OS-level screenshot watcher and does not change screenshot settings for macOS, Windows, or Linux. On macOS, setup offers to install a Finder Quick Action for right-click uploads; this is enabled by default and can be skipped.

Setup also asks for an agent project ID, defaulting to a slug of the checkout directory name. Agent uploads use `agents/<project-id>/...`, and agent listing is filtered to that project. Override it non-interactively with `--project-id <slug>` or at runtime with `STARSHOT_PROJECT_ID`.

Project IDs provide organization, project-specific listing, and lifecycle prefixes inside a shared bucket. They are not an authorization boundary: configurations sharing one Worker `AUTH_TOKEN` can still access the same Worker. Use a separate Worker token with enforced authorization, or a separate Worker and bucket, when projects require hard PII isolation.

R2 keys are split by prefix: `humans/...` for normal screenshot uploads and `agents/...` for agent/headless uploads. Set bucket lifecycle rules in Cloudflare for retention, for example deleting `agents/` after fewer days than `humans/`.

Useful setup flags: `--wrangler-profile <name>`, `--cloudflare-account-id <id>`, `--bucket-mode create|existing|skip`, `--token-mode generate|reuse`, `--secret-mode now|skip`, `--project-id <slug>`, `--endpoint-mode custom-domain|workers-dev`, `--custom-domain`, `--custom-domain <hostname>`, `--no-custom-domain`, `--agent-max-width 1280`, `--agent-quality 60`, `--install-finder-service`, `--skip-finder-service`.

```sh
starshot config:check
starshot deploy
```

When developing from source, `bun run dev` still starts the local Worker.

## Upload

```sh
bun run starshot upload-file ./screenshot.png
cargo run -- upload-file ./screenshot.png --scope humans
```

The TypeScript command can generate agent-friendly previews before upload. The native Rust command is the universal fast path for direct file upload and works on Linux, macOS, and Windows.

On macOS, you can add a Finder Quick Action for selected image files:

```sh
scripts/install-macos-finder-service.sh
```

Existing installations upgrading from Starshot 0.2.2 or earlier should authorize the Finder action once from Terminal:

```sh
starshot finder-auth
```

This copies the existing upload token into a dedicated login-Keychain item that Finder can read without an invisible biometric prompt. New `starshot setup` runs create this item automatically.

That service does not watch folders or change screenshot settings; it uploads the file you right-clicked and copies the URL to the clipboard.

By default, the Finder action resolves secrets through Varlock/Keychain each time. To avoid repeated prompts during a local session, you can opt into a per-session plaintext cache when installing the Finder action:

```sh
STARSHOT_FINDER_SESSION_CACHE=1 scripts/install-macos-finder-service.sh
```

The cache is written with `0600` permissions under the current user's temporary directory. It is convenient, but it is not equivalent to Keychain isolation.

## Agents

Fast local preview path:

```sh
bun run starshot agent
```

Headless or Playwright screenshot:

```sh
bun run starshot agent-file ./screenshot.png --format path
bun run starshot upload-file ./screenshot.png
```

Formats: `path`, `url`, `env`, `json`. Agent uploads use the `agents/` R2 prefix.

## URLs

```sh
bun run starshot last
bun run starshot list --since 1d
bun run starshot list --since 1h --scope agents
bun run starshot copy --since 1d
```

`last` prints the latest URL. `list` prints readable timestamps and URLs. `copy` puts matching URLs on the clipboard.

## Offline

If an upload fails because the network or Worker is unavailable, Starshot can queue it locally when using the queue-aware TypeScript scripts. Public URLs appear after sync:

```sh
bun run starshot sync
bun run starshot status
bun run starshot list --since 1d
```

If installed as a package, use:

```sh
bunx starshot setup
bunx starshot upload-file ./screenshot.png
```

## Release packaging

Maintainers can build the native macOS client, self-contained Homebrew archive, and rendered formula with:

```sh
bun install --frozen-lockfile
scripts/build-homebrew-release.sh
```

Publish `build/homebrew-release/starshot-macos.zip` on the matching `vX.Y.Z` GitHub release, then copy `build/homebrew-release/starshot.rb` to the `rockstarsunlimited/homebrew-starshot` tap. Tag pushes build and attach the prebuilt Linux x86_64 archive automatically.

## Checks

```sh
cargo fmt --check
cargo test
cargo clippy --all-targets --target wasm32-unknown-unknown -- -D warnings
cargo check --target wasm32-unknown-unknown
worker-build --release
bun run typecheck
bun run scan
```

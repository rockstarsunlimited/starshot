$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$Output = Join-Path $Root "build/windows-release"
$Package = Join-Path $Output "package"
$Archive = Join-Path $Output "starshot-windows-x86_64.zip"

Remove-Item $Output -Recurse -Force -ErrorAction SilentlyContinue
New-Item (Join-Path $Package "build") -ItemType Directory -Force | Out-Null
cargo build --locked --release --bin starshot

Copy-Item "$Root/bin", "$Root/scripts", "$Root/src", "$Root/node_modules" $Package -Recurse
Copy-Item "$Root/.env.schema", "$Root/Cargo.lock", "$Root/Cargo.toml", "$Root/LICENSE", "$Root/README.md", "$Root/package.json", "$Root/wrangler.toml" $Package
Copy-Item "$Root/build/index.js" "$Package/build/index.js"
Copy-Item "$Root/target/release/starshot.exe" "$Package/bin/starshot-native.exe"
New-Item "$Package/starshot-prebuilt-worker.marker" -ItemType File | Out-Null

Compress-Archive -Path "$Package/*" -DestinationPath $Archive
Write-Output $Archive
Get-FileHash $Archive -Algorithm SHA256

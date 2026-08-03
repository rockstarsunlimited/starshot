$ErrorActionPreference = "Stop"

if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
  throw "Bun is required. Install it from https://bun.sh and rerun this installer."
}
if ($env:PROCESSOR_ARCHITECTURE -ne "AMD64") {
  throw "Starshot's prebuilt installer currently supports Windows x86_64 only."
}

$Version = if ($env:STARSHOT_VERSION) { $env:STARSHOT_VERSION.TrimStart("v") } else { "latest" }
$Asset = "starshot-windows-x86_64.zip"
$Url = if ($Version -eq "latest") {
  "https://github.com/rockstarsunlimited/starshot/releases/latest/download/$Asset"
} else {
  "https://github.com/rockstarsunlimited/starshot/releases/download/v$Version/$Asset"
}
$InstallRoot = if ($env:STARSHOT_INSTALL_DIR) { $env:STARSHOT_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "Programs/Starshot" }
$TempDir = Join-Path ([IO.Path]::GetTempPath()) ("starshot-install-" + [guid]::NewGuid())

try {
  New-Item $TempDir -ItemType Directory | Out-Null
  $Archive = Join-Path $TempDir $Asset
  Write-Host "Downloading $Url"
  Invoke-WebRequest $Url -OutFile $Archive
  New-Item $InstallRoot -ItemType Directory -Force | Out-Null
  Expand-Archive $Archive -DestinationPath $InstallRoot -Force

  $Launcher = Join-Path $InstallRoot "starshot.cmd"
  "@echo off`r`nset STARSHOT_EXECUTABLE=%~f0`r`nbun `"$InstallRoot\bin\starshot.ts`" %*`r`n" | Set-Content $Launcher -Encoding ASCII
  Copy-Item "$InstallRoot/bin/starshot-native.exe" "$InstallRoot/starshot-native.exe" -Force

  $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
  if (-not $UserPath) { $UserPath = "" }
  if (($UserPath -split ";") -notcontains $InstallRoot) {
    [Environment]::SetEnvironmentVariable("Path", (($UserPath.TrimEnd(";"), $InstallRoot) -join ";"), "User")
    Write-Host "Added $InstallRoot to your user PATH. Open a new terminal before running Starshot."
  }
  Write-Host "Installed Starshot to $InstallRoot"
  Write-Host "Next: starshot setup"
} finally {
  Remove-Item $TempDir -Recurse -Force -ErrorAction SilentlyContinue
}

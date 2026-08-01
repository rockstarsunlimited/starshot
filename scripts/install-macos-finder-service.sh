#!/bin/sh
set -eu

SERVICE_NAME="${STARSHOT_SERVICE_NAME:-Starshot Upload}"
SERVICE_DIR="$HOME/Library/Services/$SERVICE_NAME.workflow"
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STARSHOT_EXECUTABLE="${STARSHOT_EXECUTABLE:-$(command -v starshot || true)}"
if [ -z "$STARSHOT_EXECUTABLE" ]; then
  STARSHOT_EXECUTABLE="$REPO_DIR/bin/starshot.ts"
fi
case "$STARSHOT_EXECUTABLE" in
  /*) ;;
  *) STARSHOT_EXECUTABLE="$(cd "$(dirname "$STARSHOT_EXECUTABLE")" && pwd)/$(basename "$STARSHOT_EXECUTABLE")" ;;
esac
LOG_DIR="$HOME/Library/Logs/Starshot"
SESSION_CACHE="${STARSHOT_FINDER_SESSION_CACHE:-0}"

shell_quote() {
  printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"
}

xml_escape() {
  printf '%s' "$1" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g; s/"/\&quot;/g; s/'"'"'/\&apos;/g'
}

RUNNER_COMMAND="$(xml_escape "$(shell_quote "$STARSHOT_EXECUTABLE") finder-upload")"

mkdir -p "$SERVICE_DIR/Contents" "$LOG_DIR"

cat > "$SERVICE_DIR/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "https://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>NSServices</key>
  <array>
    <dict>
      <key>NSMenuItem</key>
      <dict>
        <key>default</key>
        <string>$SERVICE_NAME</string>
      </dict>
      <key>NSMessage</key>
      <string>runWorkflowAsService</string>
      <key>NSRequiredContext</key>
      <dict>
        <key>NSTextContent</key>
        <string>FilePath</string>
      </dict>
      <key>NSSendFileTypes</key>
      <array>
        <string>public.image</string>
      </array>
    </dict>
  </array>
</dict>
</plist>
PLIST

cat > "$SERVICE_DIR/Contents/document.wflow" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "https://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>AMApplicationBuild</key>
  <string>521</string>
  <key>AMApplicationVersion</key>
  <string>2.10</string>
  <key>AMDocumentVersion</key>
  <string>2</string>
  <key>actions</key>
  <array>
    <dict>
      <key>action</key>
      <dict>
        <key>AMAccepts</key>
        <dict>
          <key>Container</key>
          <string>List</string>
          <key>Optional</key>
          <false/>
          <key>Types</key>
          <array>
            <string>com.apple.cocoa.path</string>
          </array>
        </dict>
        <key>AMActionVersion</key>
        <string>2.0.3</string>
        <key>AMApplication</key>
        <array>
          <string>Automator</string>
        </array>
        <key>AMParameterProperties</key>
        <dict/>
        <key>AMProvides</key>
        <dict>
          <key>Container</key>
          <string>List</string>
          <key>Types</key>
          <array>
            <string>com.apple.cocoa.string</string>
          </array>
        </dict>
        <key>ActionBundlePath</key>
        <string>/System/Library/Automator/Run Shell Script.action</string>
        <key>ActionName</key>
        <string>Run Shell Script</string>
        <key>ActionParameters</key>
        <dict>
          <key>COMMAND_STRING</key>
          <string>mkdir -p "$HOME/Library/Logs/Starshot"; STARSHOT_FINDER_SESSION_CACHE="$SESSION_CACHE" $RUNNER_COMMAND "\$@" >> "$HOME/Library/Logs/Starshot/finder-service.log" 2>> "$HOME/Library/Logs/Starshot/finder-service.err" &amp;</string>
          <key>CheckedForUserDefaultShell</key>
          <false/>
          <key>inputMethod</key>
          <integer>1</integer>
          <key>shell</key>
          <string>/bin/sh</string>
          <key>source</key>
          <string></string>
        </dict>
        <key>BundleIdentifier</key>
        <string>com.apple.RunShellScript</string>
        <key>CFBundleVersion</key>
        <string>2.0.3</string>
        <key>CanShowSelectedItemsWhenRun</key>
        <false/>
        <key>CanShowWhenRun</key>
        <true/>
      </dict>
      <key>isViewVisible</key>
      <true/>
    </dict>
  </array>
  <key>connectors</key>
  <dict/>
  <key>workflowMetaData</key>
  <dict>
    <key>serviceInputTypeIdentifier</key>
    <string>com.apple.Automator.fileSystemObject</string>
    <key>serviceOutputTypeIdentifier</key>
    <string>com.apple.Automator.nothing</string>
    <key>serviceProcessesInput</key>
    <integer>0</integer>
    <key>workflowTypeIdentifier</key>
    <string>com.apple.Automator.servicesMenu</string>
  </dict>
</dict>
</plist>
PLIST

plutil -lint "$SERVICE_DIR/Contents/Info.plist" "$SERVICE_DIR/Contents/document.wflow" >/dev/null
echo "Installed Finder Quick Action: $SERVICE_NAME"
echo "$SERVICE_DIR"

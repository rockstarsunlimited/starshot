#!/bin/sh
set -eu

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) asset="starshot-linux-x86_64.tar.gz" ;;
  *) echo "Starshot's prebuilt installer currently supports Linux x86_64 only." >&2; exit 1 ;;
esac

if ! command -v bun >/dev/null 2>&1; then
  echo "Bun is required. Install it from https://bun.sh and rerun this installer." >&2
  exit 1
fi
if ! command -v curl >/dev/null 2>&1; then
  echo "curl is required to install Starshot." >&2
  exit 1
fi

if ! command -v magick >/dev/null 2>&1 &&
  { ! command -v convert >/dev/null 2>&1 || ! command -v identify >/dev/null 2>&1; }; then
  echo ""
  echo "Optional: install ImageMagick to resize agent previews:"
  echo "  Debian/Ubuntu: sudo apt-get install imagemagick"
  echo "  Fedora/RHEL:   sudo dnf install ImageMagick"
  echo "  Alpine:        sudo apk add imagemagick"
  echo "  Arch:          sudo pacman -S imagemagick"
  echo "Without it, Starshot will use original images for agent previews."
fi

version="${STARSHOT_VERSION:-latest}"
if [ "$version" = "latest" ]; then
  url="https://github.com/rockstarsunlimited/starshot/releases/latest/download/$asset"
else
  url="https://github.com/rockstarsunlimited/starshot/releases/download/v${version#v}/$asset"
fi

install_root="${STARSHOT_INSTALL_DIR:-$HOME/.local/lib/starshot}"
bin_dir="${STARSHOT_BIN_DIR:-$HOME/.local/bin}"
temp_dir="$(mktemp -d "${TMPDIR:-/tmp}/starshot-install.XXXXXX")"
trap 'rm -rf "$temp_dir"' EXIT HUP INT TERM

echo "Downloading $url"
curl -fL "$url" -o "$temp_dir/starshot.tar.gz"
mkdir -p "$temp_dir/package" "$install_root" "$bin_dir"
tar -xzf "$temp_dir/starshot.tar.gz" -C "$temp_dir/package"
cp -R "$temp_dir/package/." "$install_root/"

launcher="$bin_dir/starshot"
cat > "$temp_dir/starshot" <<EOF
#!/bin/sh
export STARSHOT_EXECUTABLE="\$0"
exec bun "$install_root/bin/starshot.ts" "\$@"
EOF
chmod 0755 "$temp_dir/starshot"
mv "$temp_dir/starshot" "$launcher"
ln -sf "$install_root/bin/starshot-native" "$bin_dir/starshot-native"

echo "Installed Starshot to $install_root"
echo "Command: $launcher"
case ":$PATH:" in
  *":$bin_dir:"*) ;;
  *) echo "Add $bin_dir to PATH, then run: starshot setup" ;;
esac

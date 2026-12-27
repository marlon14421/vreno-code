#!/bin/sh
# Installs the newest version of Vreno Code on macOS and Linux for the current user.
# Usage: curl -fsSL https://raw.githubusercontent.com/marlon14421/vreno-code/main/scripts/install.sh | sh

set -eu

RELEASES="https://github.com/marlon14421/vreno-code/releases/latest/download"
ICON="https://raw.githubusercontent.com/marlon14421/vreno-code/main/src-tauri/icons/128x128.png"

fail() {
  echo "Error: $1" >&2
  exit 1
}

address() {
  tr -d '\n\r ' < "$work/latest.json" | sed -n "s/.*\"$1\":{\([^}]*\)}.*/\1/p" | sed -n 's/.*"url":"\([^"]*\)".*/\1/p'
}

download() {
  curl -fL --proto '=https' --retry 3 "$1" -o "$2" || fail "The download failed: $1"
}

install_macos() {
  url=$(address "darwin-aarch64")
  [ -n "$url" ] || fail "The macOS version of this release is not ready yet. Please try again later."
  download "$url" "$work/app.tar.gz"
  tar -xzf "$work/app.tar.gz" -C "$work"
  [ -d "$work/Vreno Code.app" ] || fail "The download is not complete."
  target="/Applications"
  [ -w "$target" ] || target="$HOME/Applications"
  mkdir -p "$target"
  rm -rf "$target/Vreno Code.app"
  mv "$work/Vreno Code.app" "$target/"
  echo "Done. Vreno Code is in $target."
}

install_linux() {
  [ "$(uname -m)" = "x86_64" ] || fail "Only x86_64 is supported on Linux for now. You can build it from source."
  url=$(address "linux-x86_64")
  [ -n "$url" ] || fail "No Linux version was found."
  data="${XDG_DATA_HOME:-$HOME/.local/share}"
  programs="$data/vreno-code"
  mkdir -p "$programs" "$HOME/.local/bin" "$data/applications"
  download "$url" "$work/app"
  chmod +x "$work/app"
  mv "$work/app" "$programs/Vreno-Code.AppImage"
  curl -fsSL "$ICON" -o "$programs/icon.png" || true
  ln -sf "$programs/Vreno-Code.AppImage" "$HOME/.local/bin/vreno-code"
  cat > "$data/applications/vreno-code.desktop" << ENTRY
[Desktop Entry]
Type=Application
Name=Vreno Code
Comment=One window for every AI coding agent
Exec="$programs/Vreno-Code.AppImage"
Icon=$programs/icon.png
Categories=Development;
Terminal=false
ENTRY
  echo "Done. Start Vreno Code from your app menu or with: $HOME/.local/bin/vreno-code"
  echo "If it does not start, install FUSE, for example with: sudo apt install libfuse2"
}

command -v curl > /dev/null || fail "curl is needed."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL "$RELEASES/latest.json" -o "$work/latest.json" || fail "No release was found."

case "$(uname -s)" in
  Darwin) install_macos ;;
  Linux) install_linux ;;
  *) fail "Use install.ps1 on Windows." ;;
esac

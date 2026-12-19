#!/usr/bin/env sh
set -eu

REPO="mraleko/local-files-plus"
APP_NAME="local-files-plus"
BASE_URL="https://github.com/${REPO}/releases/latest/download"

# Pick up Spicetify immediately even if it was just installed in the same Terminal window
if [ -d "${HOME}/.spicetify" ]; then
  PATH="${HOME}/.spicetify:${PATH}"
  export PATH
fi

if ! command -v spicetify >/dev/null 2>&1; then
  echo ""
  echo "[Local Files +] Spicetify isn't installed yet."
  echo "Run Step 1 first to install Spicetify:"
  echo "  curl -fsSL https://raw.githubusercontent.com/spicetify/cli/main/install.sh | sh"
  echo ""
  echo "Then re-run this installer."
  exit 1
fi

# Ensure Spicetify has generated its initial config directory
CONFIG_FILE="$(spicetify -c 2>/dev/null || true)"
if [ -z "${CONFIG_FILE}" ] || [ ! -f "${CONFIG_FILE}" ]; then
  spicetify >/dev/null 2>&1 || true
  CONFIG_FILE="$(spicetify -c 2>/dev/null || true)"
fi

if [ -n "${CONFIG_FILE}" ]; then
  CONFIG_DIR="$(dirname "${CONFIG_FILE}")"
else
  CONFIG_DIR="${SPICETIFY_CONFIG:-${HOME}/.config/spicetify}"
fi

TARGET_DIR="${CONFIG_DIR}/CustomApps/${APP_NAME}"
mkdir -p "${TARGET_DIR}"

echo "[Local Files +] Downloading latest release into ${TARGET_DIR}..."
for file in manifest.json index.js extension.js; do
  curl -fsSL "${BASE_URL}/${file}" -o "${TARGET_DIR}/${file}"
done

echo "[Local Files +] Enabling custom app in Spicetify..."
spicetify config custom_apps "${APP_NAME}"

if ! spicetify apply; then
  echo "[Local Files +] Creating initial Spicetify backup and applying..."
  if ! spicetify backup apply; then
    echo ""
    echo "[Local Files +] Spicetify could not patch Spotify."
    if [ "$(uname -s)" = "Linux" ]; then
      echo "On Linux, Spicetify needs write permissions to Spotify (Snap isn't supported):"
      echo "  sudo chmod a+wr /usr/share/spotify"
      echo "  sudo chmod a+wr /usr/share/spotify/Apps -R"
      echo "Then re-run this installer."
    else
      echo "Make sure desktop Spotify (from https://www.spotify.com/download/) is installed and signed in once, then re-run this installer."
    fi
    exit 1
  fi
fi

echo ""
echo "[Local Files +] Installed! Spotify will reopen with the Library button in the top bar."

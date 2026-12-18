#!/usr/bin/env sh
set -eu

REPO="mraleko/local-files-plus"
APP_NAME="local-files-plus"
BASE_URL="https://github.com/${REPO}/releases/latest/download"

if ! command -v spicetify >/dev/null 2>&1; then
  echo "[Local Files +] Error: spicetify CLI not found. Install Spicetify first: https://spicetify.app/docs/getting-started" >&2
  exit 1
fi

CONFIG_DIR="$(spicetify -c 2>/dev/null | xargs -r dirname 2>/dev/null || true)"
if [ -z "${CONFIG_DIR}" ] || [ ! -d "${CONFIG_DIR}" ]; then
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
spicetify apply

echo "[Local Files +] Installed successfully!"

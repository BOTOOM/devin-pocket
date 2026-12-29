#!/bin/sh
# Avoid incomplete background tiles on Linux hosts running SwiftShader.
cd "$(dirname "$0")" || exit 1
chrome=$(node -p "require('@playwright/test').chromium.executablePath()") || exit 1
exec "$chrome" "$@" \
  --disable-gpu-compositing --disable-gpu-rasterization --disable-gpu --disable-features=UseSkiaRenderer

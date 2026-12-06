#!/usr/bin/env bash
# 06_package.sh - Packages Android resources, assets, and classes.dex into unaligned.apk.
set -euo pipefail

export ANDROID_DATA="${ANDROID_DATA:-/data}"

winpath() {
    if command -v cygpath >/dev/null 2>&1; then
        cygpath -m "$1"
    else
        printf '%s' "$1"
    fi
}

resolve_python() {
    local cand
    for cand in "${PYTHON:-}" python3 python; do
        [ -n "$cand" ] || continue
        if { [ -x "$cand" ] || command -v "$cand" >/dev/null 2>&1; } && "$cand" -c "import sys" >/dev/null 2>&1; then
            printf '%s' "$cand"
            return 0
        fi
    done
    return 1
}

PYTHON_BIN="$(resolve_python || true)"
[ -n "$PYTHON_BIN" ] || { echo "Error: working python interpreter not found" >&2; exit 1; }

UNALIGNED_APK="${1:-$BUILD_DIR/unaligned.apk}"
MANIFEST="${2:-$APP_DIR/src/main/AndroidManifest.xml}"
RES_DIR="${3:-$APP_DIR/src/main/res}"
ANDROID_JAR="${4:-$TOOLS_DIR/android.jar}"
STAGE_ASSETS="${5:-$BUILD_DIR/staging/assets}"
DEX_FILE="${6:-$BUILD_DIR/dex/classes.dex}"
BUILD_RES_DIR="${7:-${BUILD_DIR:-}/res}"

RES_ARGS=()
if [ -n "${BUILD_RES_DIR:-}" ] && [ -d "$BUILD_RES_DIR" ]; then
    RES_ARGS+=(-S "$(winpath "$BUILD_RES_DIR")")
fi
RES_ARGS+=(-S "$(winpath "$RES_DIR")" --auto-add-overlay)

echo "[*] [06_package] Packaging base resources into unaligned APK..."
aapt package -f \
    -M "$(winpath "$MANIFEST")" \
    "${RES_ARGS[@]}" \
    -I "$(winpath "$ANDROID_JAR")" \
    -F "$(winpath "$UNALIGNED_APK")"

echo "[*] [06_package] Injecting classes.dex and assets into APK..."
"$PYTHON_BIN" - "$(winpath "$UNALIGNED_APK")" "$(winpath "$DEX_FILE")" "$(winpath "$STAGE_ASSETS")" <<'PY'
import sys, zipfile, os

apk_path = sys.argv[1]
dex_path = sys.argv[2]
assets_dir = sys.argv[3]

with zipfile.ZipFile(apk_path, "a", compression=zipfile.ZIP_DEFLATED) as z:
    z.write(dex_path, "classes.dex")
    if os.path.isdir(assets_dir):
        staging_parent = os.path.dirname(assets_dir)
        for root, dirs, files in os.walk(assets_dir):
            for f in files:
                full = os.path.join(root, f)
                rel = os.path.relpath(full, staging_parent).replace(os.sep, "/")
                # Avoid recompressing already-compressed archives
                comp = zipfile.ZIP_STORED if f.endswith(('.gz', '.tgz', '.zip', '.png', '.jpg')) else zipfile.ZIP_DEFLATED
                z.write(full, rel, compress_type=comp)
PY

echo "[OK] [06_package] Created $(stat -c%s "$UNALIGNED_APK") bytes unaligned.apk"

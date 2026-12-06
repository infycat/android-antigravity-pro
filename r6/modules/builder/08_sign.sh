#!/usr/bin/env bash
# 08_sign.sh - Signs the aligned APK using apksigner and debug.keystore.
set -euo pipefail

winpath() {
    if command -v cygpath >/dev/null 2>&1; then
        cygpath -m "$1"
    else
        printf '%s' "$1"
    fi
}

run_apksigner() {
    if command -v cygpath >/dev/null 2>&1; then
        local apksigner_bin apksigner_dir apksigner_jar
        apksigner_bin="$(command -v apksigner 2>/dev/null || command -v apksigner.bat 2>/dev/null || true)"
        if [ -n "$apksigner_bin" ]; then
            apksigner_dir="$(cd "$(dirname "$apksigner_bin")" && pwd)"
            apksigner_jar="$apksigner_dir/lib/apksigner.jar"
            if [ -f "$apksigner_jar" ]; then
                java -Xmx1024M -Xss1m -jar "$(winpath "$apksigner_jar")" "$@"
                return $?
            fi
        fi
    fi
    apksigner "$@"
}

if [ "${AGY_PUBLIC_RELEASE:-0}" = "1" ]; then
    exec "${PYTHON_BIN:-python}" "${PROJECT_ROOT}/tools/sign_public_apk.py" --config "${AGY_SIGNING_CONFIG:?external signing config required}" --input "${1:?aligned APK required}" --output "${2:?output required}"
fi

ALIGNED_APK="${1:-$BUILD_DIR/aligned.apk}"
OUT_APK="${2:-$DIST_DIR/antigravity.apk}"
KEYSTORE="${3:-$TOOLS_DIR/debug.keystore}"
KEY_ALIAS="${4:-androiddebugkey}"
KEY_PASS="${5:-android}"
STORE_PASS="${6:-android}"

echo "[*] [08_sign] Signing APK with debug.keystore..."
mkdir -p "$(dirname "$OUT_APK")"

run_apksigner sign \
    --ks "$(winpath "$KEYSTORE")" \
    --ks-key-alias "$KEY_ALIAS" \
    --ks-pass "pass:$STORE_PASS" \
    --key-pass "pass:$KEY_PASS" \
    --out "$(winpath "$OUT_APK")" \
    "$(winpath "$ALIGNED_APK")"

echo "[OK] [08_sign] Signed APK created: $OUT_APK ($(stat -c%s "$OUT_APK") bytes)"

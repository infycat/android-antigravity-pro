#!/usr/bin/env bash
# 09_verify.sh - Verifies APK signature scheme and integrity using apksigner.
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

APK="${1:-$DIST_DIR/antigravity.apk}"

echo "[*] [09_verify] Verifying APK signature..."
[ -f "$APK" ] || { echo "Error: APK not found: $APK" >&2; exit 1; }

run_apksigner verify --verbose "$(winpath "$APK")"
echo "[SUCCESS] [09_verify] APK verification PASSED: $APK"

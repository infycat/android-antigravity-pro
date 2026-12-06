#!/usr/bin/env bash
# build_apk.sh - Master orchestrator for building, dexing, packaging, and signing Antigravity APK.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
export BUILD_DIR="$PROJECT_ROOT/build"
export DIST_DIR="$PROJECT_ROOT/dist"
export APP_DIR="$PROJECT_ROOT/app"
export TOOLS_DIR="$PROJECT_ROOT/tools"

if [ -d "/data/user/0/com.agy.dev/files" ] && [ -w "/data/user/0/com.agy.dev/files" ]; then
    export HOME="/data/user/0/com.agy.dev/files"
    export PATH="/data/user/0/com.agy.dev/files/usr/bin:$PATH"
elif [ -d "/data/user/0/com.agy/files" ] && [ -w "/data/user/0/com.agy/files" ]; then
    export HOME="/data/user/0/com.agy/files"
    export PATH="/data/user/0/com.agy/files/usr/bin:$PATH"
fi
export LANG=C.UTF-8
export LC_ALL=C.UTF-8

export FAST_BUILD=0
export DEV_MODE=0
export CLEAN_BUILD=0
export AGY_PUBLIC_RELEASE="${AGY_PUBLIC_RELEASE:-0}"
export NO_BYPASS="${NO_BYPASS:-0}"
if [ "${REGION_BYPASS:-0}" = "1" ] || [ "${BYPASS:-0}" = "1" ]; then export NO_BYPASS=0; fi
if [ "${SKIP_GATES:-0}" = "1" ]; then export NO_BYPASS=1; fi
export CUSTOM_PREFIX=""
export CUSTOM_OUT=""

while [ $# -gt 0 ]; do
    case "$1" in
        --public-release)
            export AGY_PUBLIC_RELEASE=1
            shift
            ;;
        --fast)
            export FAST_BUILD=1
            shift
            ;;
        --clean)
            export CLEAN_BUILD=1
            shift
            ;;
        --dev|-d)
            export DEV_MODE=1
            shift
            ;;
        --bypass|--region-bypass)
            export NO_BYPASS=0
            shift
            ;;
        --no-bypass|--nobypass|--no-region-bypass|--skip-gates|--no-gates|--standard)
            export NO_BYPASS=1
            shift
            ;;
        --prefix)
            export CUSTOM_PREFIX="$2"
            shift 2
            ;;
        --out|-o)
            export CUSTOM_OUT="$2"
            shift 2
            ;;
        --help|-h)
            cat <<'USAGE'
Usage: bash build.sh [--fast] [--clean] [--region-bypass] [--public-release]
                    [--prefix NAME] [--out FILE]
Root build.sh defaults to region-bypass. --standard is an explicit legacy opt-out.
Public flavor requires region-bypass and external AGY_SIGNING_CONFIG.
--help prints this text without building; unknown options fail before any build.
USAGE
            exit 0
            ;;
        *)
            echo "[ERROR] Unknown argument: $1" >&2
            exit 2
            ;;
    esac
done

if [ "$AGY_PUBLIC_RELEASE" = "1" ]; then
    [ "$NO_BYPASS" = "0" ] || { echo "[ERROR] Public flavor requires region-bypass" >&2; exit 1; }
    [ "$DEV_MODE" = "0" ] || { echo "[ERROR] --public-release conflicts with --dev" >&2; exit 1; }
    [ -n "${AGY_SIGNING_CONFIG:-}" ] || { echo "[ERROR] Public release requires external AGY_SIGNING_CONFIG; no debug-key fallback" >&2; exit 1; }
fi
BASE_PREFIX="${CUSTOM_PREFIX:-antigravity}"
if [ "$AGY_PUBLIC_RELEASE" = "1" ]; then BASE_PREFIX="${CUSTOM_PREFIX:-antigravity-pro-public}"; fi

if [ -n "$CUSTOM_OUT" ]; then
    OUT_APK="$CUSTOM_OUT"
    EDITION_LABEL="CUSTOM OUTPUT ($OUT_APK)"
elif [ "$DEV_MODE" = "1" ]; then
    if [ "$NO_BYPASS" = "0" ]; then
        OUT_APK="$DIST_DIR/${BASE_PREFIX}-dev-region-bypass.apk"
        EDITION_LABEL="DEV EDITION WITH REGION BYPASS (com.agy.dev, port 45158, debuggable)"
    else
        OUT_APK="$DIST_DIR/${BASE_PREFIX}-dev.apk"
        EDITION_LABEL="DEV EDITION STANDARD (com.agy.dev, port 45158, debuggable, standard gates)"
    fi
else
    if [ "$NO_BYPASS" = "0" ]; then
        OUT_APK="$DIST_DIR/${BASE_PREFIX}-region-bypass.apk"
        EDITION_LABEL="RELEASE EDITION WITH REGION BYPASS (com.agy, port 45157, with account eligibility bypass)"
    else
        OUT_APK="$DIST_DIR/${BASE_PREFIX}.apk"
        EDITION_LABEL="RELEASE EDITION STANDARD (com.agy, port 45157, original gates)"
    fi
fi


[ "$AGY_PUBLIC_RELEASE" = "1" ] && EDITION_LABEL="PUBLIC RELEASE: independent com.agy.pro, CDP disabled, external signing required"
echo "============================================================"
echo "  ANTIGRAVITY V2 APK BUILD PIPELINE"
echo "  $EDITION_LABEL"
if [ "$FAST_BUILD" = "1" ]; then
    echo "  [MODE: FAST ITERATION (UNCOMPRESSED ASSETS & CACHE)]"
fi
echo "============================================================"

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

# Check host tools
PYTHON_BIN="$(resolve_python || true)"
if [ -z "$PYTHON_BIN" ]; then
    echo "[ERROR] Missing required build tool: python3" >&2
    exit 1
fi
export PYTHON="$PYTHON_BIN"

for tool in aapt javac java; do
    if ! command -v "$tool" >/dev/null 2>&1; then
        echo "[ERROR] Missing required build tool: $tool" >&2
        exit 1
    fi
done
if ! command -v apksigner >/dev/null 2>&1 && ! command -v apksigner.bat >/dev/null 2>&1; then
    echo "[ERROR] Missing required build tool: apksigner" >&2
    exit 1
fi

# Edition-isolated step cache under build/.cache/<edition>_dev<DEV_MODE>/
KEY_ARGS=(--print-keys --project-root "$(winpath "$PROJECT_ROOT")" --custom-prefix "$CUSTOM_PREFIX")
if [ "$NO_BYPASS" = "1" ]; then
    KEY_ARGS+=(--no-bypass)
    NO_BYPASS_PY="True"
else
    KEY_ARGS+=(--region-bypass)
    NO_BYPASS_PY="False"
fi
[ "$DEV_MODE" = "1" ] && KEY_ARGS+=(--dev-mode)
[ "$FAST_BUILD" = "1" ] && KEY_ARGS+=(--fast-build)

while IFS='=' read -r k v; do
    v="${v%$'\r'}"
    case "$k" in
        CACHE_EDITION) CACHE_EDITION="$v" ;;
        CACHE_NAMESPACE) CACHE_NAMESPACE="$v" ;;
        DEX_KEY) DEX_KEY="$v" ;;
        STAGE_KEY) STAGE_KEY="$v" ;;
        ALIGNED_KEY) ALIGNED_KEY="$v" ;;
    esac
done < <("$PYTHON_BIN" "$(winpath "$SCRIPT_DIR/05_stage_assets.py")" "${KEY_ARGS[@]}")

CACHE_ROOT="$BUILD_DIR/.cache/$CACHE_NAMESPACE"
mkdir -p "$BUILD_DIR" "$DIST_DIR" "$CACHE_ROOT"

if [ "$CLEAN_BUILD" = "1" ]; then
    echo "[*] --clean requested: wiping edition cache ($CACHE_NAMESPACE) and build dirs..."
    rm -rf "$CACHE_ROOT" "$BUILD_DIR/gen" "$BUILD_DIR/res" "$BUILD_DIR/obj" "$BUILD_DIR/dex" \
           "$BUILD_DIR/staging" "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/aligned.apk" "$BUILD_DIR/AndroidManifest.xml"
    mkdir -p "$CACHE_ROOT"
fi

ALIGNED_CACHE_DIR="$CACHE_ROOT/aligned/$ALIGNED_KEY"
ALIGNED_CACHE_FILE="$ALIGNED_CACHE_DIR/aligned.apk"

if [ "$CLEAN_BUILD" = "0" ] && [ -f "$ALIGNED_CACHE_FILE" ] && [ -s "$ALIGNED_CACHE_FILE" ]; then
    echo -e "\n>>> [1-7/8] [CACHE HIT] Reusing edition-isolated aligned APK ($CACHE_NAMESPACE, no_bypass=$NO_BYPASS_PY, key=${ALIGNED_KEY:0:12})..."
    cp -f "$ALIGNED_CACHE_FILE" "$BUILD_DIR/aligned.apk"
else
    DEX_CACHE_DIR="$CACHE_ROOT/dex/$DEX_KEY"
    if [ "$CLEAN_BUILD" = "0" ] && [ -f "$DEX_CACHE_DIR/dex/classes.dex" ] && [ -f "$DEX_CACHE_DIR/AndroidManifest.xml" ]; then
        echo -e "\n>>> [1-4/8] [CACHE HIT] Reusing config/R/Java/DEX ($CACHE_NAMESPACE, key=${DEX_KEY:0:12})..."
        rm -rf "$BUILD_DIR/res" "$BUILD_DIR/dex" "$BUILD_DIR/AndroidManifest.xml"
        mkdir -p "$BUILD_DIR/res" "$BUILD_DIR/dex"
        cp -f "$DEX_CACHE_DIR/AndroidManifest.xml" "$BUILD_DIR/AndroidManifest.xml"
        cp -a "$DEX_CACHE_DIR/res/." "$BUILD_DIR/res/"
        cp -f "$DEX_CACHE_DIR/dex/classes.dex" "$BUILD_DIR/dex/classes.dex"
        TARGET_MANIFEST="$BUILD_DIR/AndroidManifest.xml"
    else
        echo "[*] Preparing fresh build dirs for phases 1-4..."
        rm -rf "$BUILD_DIR/gen" "$BUILD_DIR/res" "$BUILD_DIR/obj" "$BUILD_DIR/dex" "$BUILD_DIR/AndroidManifest.xml"
        mkdir -p "$BUILD_DIR/gen" "$BUILD_DIR/res" "$BUILD_DIR/obj" "$BUILD_DIR/dex"

        # Phase 01: Config Generation (creates BuildConfig.java, gen.xml, and build/AndroidManifest.xml)
        echo -e "\n>>> [1/8] Generating Configs..."
        "$PYTHON_BIN" "$(winpath "$SCRIPT_DIR/01_gen_config.py")" "$(winpath "$BUILD_DIR")"

        TARGET_MANIFEST="$BUILD_DIR/AndroidManifest.xml"

        # Phase 02: Generate R.java
        echo -e "\n>>> [2/8] Generating R.java..."
        bash "$SCRIPT_DIR/02_r_java.sh" "$BUILD_DIR/gen" "$TARGET_MANIFEST" "$APP_DIR/src/main/res" "$TOOLS_DIR/android.jar" "$BUILD_DIR/res"

        # Phase 03: Compile Java Sources
        echo -e "\n>>> [3/8] Compiling Java Sources..."
        bash "$SCRIPT_DIR/03_compile_java.sh" "$BUILD_DIR/obj" "$BUILD_DIR/gen" "$APP_DIR/src/main/java" "$TOOLS_DIR/android.jar"

        # Phase 04: D8 Dexing
        echo -e "\n>>> [4/8] Converting Bytecode to classes.dex (D8)..."
        bash "$SCRIPT_DIR/04_dex.sh" "$BUILD_DIR/dex" "$BUILD_DIR/obj" "$TOOLS_DIR/r8.jar" "$TOOLS_DIR/android.jar" 24

        rm -rf "$CACHE_ROOT/dex"
        mkdir -p "$DEX_CACHE_DIR.tmp.$$/res" "$DEX_CACHE_DIR.tmp.$$/dex"
        cp -f "$TARGET_MANIFEST" "$DEX_CACHE_DIR.tmp.$$/AndroidManifest.xml"
        cp -a "$BUILD_DIR/res/." "$DEX_CACHE_DIR.tmp.$$/res/"
        cp -f "$BUILD_DIR/dex/classes.dex" "$DEX_CACHE_DIR.tmp.$$/dex/classes.dex"
        mv "$DEX_CACHE_DIR.tmp.$$" "$DEX_CACHE_DIR"
    fi

    # Phase 05: Stage Assets
    echo -e "\n>>> [5/8] Staging Runtime and Web Assets..."
    rm -rf "$BUILD_DIR/staging"
    mkdir -p "$BUILD_DIR/staging"
    STAGE_FLAGS=(--cache-dir "$(winpath "$CACHE_ROOT/stage")" --project-root "$(winpath "$PROJECT_ROOT")")
    if [ "$NO_BYPASS" = "1" ]; then
        STAGE_FLAGS+=(--no-bypass)
    else
        STAGE_FLAGS+=(--region-bypass)
    fi
    [ "$DEV_MODE" = "1" ] && STAGE_FLAGS+=(--dev-mode)
    [ "$CLEAN_BUILD" = "1" ] && STAGE_FLAGS+=(--clean)
    "$PYTHON_BIN" "$(winpath "$SCRIPT_DIR/05_stage_assets.py")" "$(winpath "$BUILD_DIR/staging")" "${STAGE_FLAGS[@]}"

    # Phase 06: Package Unaligned APK
    echo -e "\n>>> [6/8] Packaging Unaligned APK..."
    rm -f "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/aligned.apk"
    bash "$SCRIPT_DIR/06_package.sh" "$BUILD_DIR/unaligned.apk" "$TARGET_MANIFEST" "$APP_DIR/src/main/res" "$TOOLS_DIR/android.jar" "$BUILD_DIR/staging/assets" "$BUILD_DIR/dex/classes.dex" "$BUILD_DIR/res"

    # Phase 07: ZipAlign
    echo -e "\n>>> [7/8] ZipAligning APK..."
    "$PYTHON_BIN" "$(winpath "$SCRIPT_DIR/align.py")" "$(winpath "$BUILD_DIR/unaligned.apk")" "$(winpath "$BUILD_DIR/aligned.apk")" 4

    rm -rf "$CACHE_ROOT/aligned"
    mkdir -p "$ALIGNED_CACHE_DIR.tmp.$$"
    cp -f "$BUILD_DIR/aligned.apk" "$ALIGNED_CACHE_DIR.tmp.$$/aligned.apk"
    mv "$ALIGNED_CACHE_DIR.tmp.$$" "$ALIGNED_CACHE_DIR"
fi

# Phase 08: Sign and Verify APK (NEVER cached/skipped)
echo -e "\n>>> [8/8] Signing and Verifying APK..."
bash "$SCRIPT_DIR/08_sign.sh" "$BUILD_DIR/aligned.apk" "$OUT_APK" "$TOOLS_DIR/debug.keystore"
bash "$SCRIPT_DIR/09_verify.sh" "$OUT_APK"
if [ "$NO_BYPASS" = "0" ] && [ -f "$TOOLS_DIR/verify_bypass_apk.py" ]; then
    "$PYTHON_BIN" "$(winpath "$TOOLS_DIR/verify_bypass_apk.py")" "$(winpath "$OUT_APK")"
fi

echo "============================================================"
echo "  BUILD SUCCESSFUL! APK CREATED:"
echo "  $OUT_APK ($(stat -c%s "$OUT_APK") bytes)"
echo "============================================================"

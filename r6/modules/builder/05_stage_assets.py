#!/usr/bin/env python3
"""
05_stage_assets.py - Stages runtime, web assets, and manifests into build/staging/assets.
"""
import sys
import os
import hashlib
import json
import shutil
import subprocess

def web_asset_ignore(asset_root):
    """Exclude development inputs from source and cached runtime web trees."""
    def ignored(directory, files):
        names = {name for name in files if name == "__pycache__" or name.endswith((".pyc", ".pyo"))}
        if os.path.relpath(directory, asset_root) == ".":
            names.update(name for name in ("main.js", "src", "tests", "build.sh", "patch_main.py", "src.manifest") if name in files)
        return names
    return ignored


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
MODULES_DIR = os.path.join(PROJECT_ROOT, "modules")
if MODULES_DIR not in sys.path:
    sys.path.insert(0, MODULES_DIR)
MANIFEST_MOD_DIR = os.path.join(MODULES_DIR, "core", "manifest")
if MANIFEST_MOD_DIR not in sys.path:
    sys.path.insert(0, MANIFEST_MOD_DIR)

from runner import prepare_runtime
import manifest_verifier


def _sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(1048576):
            h.update(chunk)
    return h.hexdigest().lower()


def _hash_tree_entries(
    project_root: str,
    rel_items,
    exclude_dirs=None,
    exclude_rel_prefixes=None,
) -> str:
    exclude_dirs = set(exclude_dirs or ())
    exclude_rel_prefixes = tuple(exclude_rel_prefixes or ())
    collected = []

    for rel_item in sorted(rel_items):
        abs_item = os.path.join(project_root, rel_item)
        if os.path.isfile(abs_item):
            norm = rel_item.replace("\\", "/")
            if not any(norm.startswith(p) for p in exclude_rel_prefixes):
                collected.append((norm, abs_item))
        elif os.path.isdir(abs_item):
            for root, dirs, files in os.walk(abs_item):
                dirs[:] = sorted(d for d in dirs if d not in exclude_dirs)
                for fname in sorted(files):
                    if fname.endswith(".pyc"):
                        continue
                    full = os.path.join(root, fname)
                    norm = os.path.relpath(full, project_root).replace("\\", "/")
                    if any(norm.startswith(p) for p in exclude_rel_prefixes):
                        continue
                    collected.append((norm, full))

    h = hashlib.sha256()
    for norm, full in sorted(set(collected)):
        h.update(norm.encode("utf-8"))
        h.update(b"\0")
        h.update(_sha256_file(full).encode("ascii"))
        h.update(b"\0")
    return h.hexdigest()


def compute_build_cache_keys(
    project_root: str = PROJECT_ROOT,
    no_bypass: bool = False,
    dev_mode: bool = False,
    fast_build: bool = False,
    custom_prefix: str = "",
) -> dict:
    edition = "standard" if no_bypass else "region-bypass"
    dev_int = 1 if dev_mode else 0
    fast_int = 1 if fast_build else 0
    public_int = 1 if os.environ.get("AGY_PUBLIC_RELEASE") == "1" else 0
    namespace = f"{edition}_dev{dev_int}" + ("_public1" if public_int else "")
    header = f"edition={edition}\nno_bypass={1 if no_bypass else 0}\ndev={dev_int}\npublic={public_int}\n"

    def salted(label: str, *parts: str) -> str:
        h = hashlib.sha256()
        h.update(header.encode("utf-8"))
        h.update(f"step={label}\n".encode("utf-8"))
        for part in parts:
            h.update(part.encode("utf-8"))
            h.update(b"\n")
        return h.hexdigest()

    dex_inputs = _hash_tree_entries(
        project_root,
        [
            "config/app.env",
            "app/src/main/AndroidManifest.xml",
            "app/src/main/res",
            "app/src/main/java",
            "modules/builder/01_gen_config.py",
            "modules/builder/02_r_java.sh",
            "modules/builder/03_compile_java.sh",
            "modules/builder/04_dex.sh",
            "tools/android.jar",
            "tools/r8.jar",
        ],
        exclude_dirs={"__pycache__"},
    )
    dex_key = salted("dex", f"prefix={custom_prefix}", dex_inputs)

    runtime_inputs = _hash_tree_entries(
        project_root,
        [
            "modules/core",
            "modules/patches",
            "modules/runner",
            "modules/builder/05_stage_assets.py",
        ],
        exclude_dirs={"__pycache__", "tests"},
    )
    runtime_key = salted("runtime", runtime_inputs)

    web_inputs = _hash_tree_entries(
        project_root,
        ["web"],
        exclude_dirs={"__pycache__", "generated", "tests"},
        exclude_rel_prefixes=("web/generated/", "web/tests/"),
    )
    web_key = salted("web", web_inputs)

    env_inputs = _hash_tree_entries(
        project_root,
        ["env"],
        exclude_dirs={"__pycache__", "dist"},
        exclude_rel_prefixes=("env/dist/",),
    )
    env_key = salted("env", env_inputs)

    stage_key = salted("stage", runtime_key, web_key, env_key)

    pkg_inputs = _hash_tree_entries(
        project_root,
        [
            "app/src/main/AndroidManifest.xml",
            "app/src/main/res",
            "modules/builder/06_package.sh",
            "modules/builder/align.py",
            "tools/android.jar",
            "tools/debug.keystore",
        ],
        exclude_dirs={"__pycache__"},
    )
    aligned_key = salted("aligned", f"fast={fast_int}", dex_key, stage_key, pkg_inputs)

    return {
        "edition": edition,
        "no_bypass": bool(no_bypass),
        "dev_mode": dev_int,
        "namespace": namespace,
        "dex_key": dex_key,
        "runtime_key": runtime_key,
        "web_key": web_key,
        "env_key": env_key,
        "stage_key": stage_key,
        "aligned_key": aligned_key,
    }


def _prune_old_entries(step_dir: str, keep_name: str):
    if not os.path.isdir(step_dir):
        return
    for name in os.listdir(step_dir):
        if name == keep_name:
            continue
        full = os.path.join(step_dir, name)
        try:
            if os.path.isdir(full):
                shutil.rmtree(full, ignore_errors=True)
            else:
                os.remove(full)
        except OSError:
            pass


def _save_tree_to_cache(src_dir: str, step_cache_root: str, key: str):
    os.makedirs(step_cache_root, exist_ok=True)
    target = os.path.join(step_cache_root, key)
    tmp_target = os.path.join(step_cache_root, f"{key}.tmp.{os.getpid()}")
    if os.path.exists(tmp_target):
        shutil.rmtree(tmp_target, ignore_errors=True)
    shutil.copytree(src_dir, tmp_target)
    if os.path.exists(target):
        shutil.rmtree(target, ignore_errors=True)
    os.replace(tmp_target, target)
    _prune_old_entries(step_cache_root, key)


def _find_bash():
    found = shutil.which("bash")
    if os.name == "nt":
        if found and not found.lower().endswith("\\system32\\bash.exe"):
            return found
        for cand in (
            r"C:\Program Files\Git\bin\bash.exe",
            r"C:\Program Files\Git\usr\bin\bash.exe",
            r"C:\Program Files (x86)\Git\bin\bash.exe",
        ):
            if os.path.isfile(cand):
                return cand
    return found or "bash"


def _verify_cached_runtime(runtime_dir: str, no_bypass: bool) -> bool:
    manifest_path = os.path.join(runtime_dir, "manifest.json")
    core_bin = os.path.join(runtime_dir, "bin", "liblanguage_server.so")
    if not os.path.isfile(manifest_path) or not os.path.isfile(core_bin):
        return False
    expected_core_sha = (
        prepare_runtime.TARGET_SHA_NO_BYPASS if no_bypass else prepare_runtime.TARGET_SHA_FULL
    )
    if _sha256_file(core_bin) != expected_core_sha:
        return False
    return bool(manifest_verifier.verify_manifest(manifest_path, runtime_dir))


def stage_assets(
    staging_dir,
    no_bypass=False,
    cache_dir=None,
    clean=False,
    project_root=PROJECT_ROOT,
    dev_mode=False,
):
    no_bypass = no_bypass or (os.environ.get("NO_BYPASS") == "1") or (os.environ.get("SKIP_GATES") == "1")
    edition = "standard" if no_bypass else "region-bypass"
    assets_dir = os.path.join(staging_dir, "assets")
    runtime_dst = os.path.join(assets_dir, "runtime")
    web_dst = os.path.join(assets_dir, "web")
    env_dst = os.path.join(assets_dir, "env")
    os.makedirs(assets_dir, exist_ok=True)
    child_env = {**os.environ, "PYTHON": sys.executable}
    bash_exe = _find_bash()

    keys = None
    if cache_dir:
        if clean and os.path.isdir(cache_dir):
            shutil.rmtree(cache_dir, ignore_errors=True)
        os.makedirs(cache_dir, exist_ok=True)
        keys = compute_build_cache_keys(
            project_root=project_root,
            no_bypass=no_bypass,
            dev_mode=dev_mode,
        )

    # 1. Runtime assets (with edition-isolated cache + manifest verification)
    print(f"[*] Staging fully patched runtime assets (edition={edition}, no_bypass={no_bypass}) -> {runtime_dst}...")
    runtime_cached = False
    if cache_dir and not clean:
        rt_cache = os.path.join(cache_dir, "runtime", keys["runtime_key"])
        if os.path.isdir(rt_cache) and _verify_cached_runtime(rt_cache, no_bypass):
            print(f"[CACHE HIT] Reusing staged runtime ({edition}, key={keys['runtime_key'][:12]})...")
            if os.path.exists(runtime_dst):
                shutil.rmtree(runtime_dst)
            shutil.copytree(rt_cache, runtime_dst)
            if _verify_cached_runtime(runtime_dst, no_bypass):
                runtime_cached = True
            else:
                shutil.rmtree(rt_cache, ignore_errors=True)

    if not runtime_cached:
        ok = prepare_runtime.prepare(dest_runtime_dir=runtime_dst, no_bypass=no_bypass)
        if not ok:
            raise RuntimeError("Failed to prepare and stage runtime assets!")
        if not _verify_cached_runtime(runtime_dst, no_bypass):
            raise RuntimeError("Staged runtime failed manifest/core verification!")
        if cache_dir:
            _save_tree_to_cache(runtime_dst, os.path.join(cache_dir, "runtime"), keys["runtime_key"])

    # 2. Web assets
    web_src = os.path.join(project_root, "web")
    if os.path.isdir(web_src):
        web_cached = False
        if cache_dir and not clean:
            w_cache = os.path.join(cache_dir, "web", keys["web_key"])
            if os.path.isdir(w_cache) and os.path.isfile(os.path.join(w_cache, "generated", "main.js")):
                print(f"[CACHE HIT] Reusing staged web assets ({edition}, key={keys['web_key'][:12]})...")
                if os.path.exists(web_dst):
                    shutil.rmtree(web_dst)
                shutil.copytree(w_cache, web_dst, ignore=web_asset_ignore(w_cache))
                web_cached = True

        if not web_cached:
            web_build_script = os.path.join(web_src, "build.sh")
            if os.path.isfile(web_build_script):
                print(f"[*] Building web bundles via {web_build_script}...")
                subprocess.check_call([bash_exe, web_build_script], cwd=project_root, env=child_env)

            print(f"[*] Staging web assets from {web_src} -> {web_dst}...")
            if os.path.exists(web_dst):
                shutil.rmtree(web_dst)

            shutil.copytree(web_src, web_dst, ignore=web_asset_ignore(web_src))
            if cache_dir:
                _save_tree_to_cache(web_dst, os.path.join(cache_dir, "web"), keys["web_key"])
            print(f"[OK] Staged web assets.")

    # 3. Env assets
    env_src = os.path.join(project_root, "env", "dist", "env")
    env_cached = False
    if cache_dir and not clean:
        e_cache = os.path.join(cache_dir, "env", keys["env_key"])
        env_check_script = os.path.join(project_root, "env", "scripts", "make_manifest.py")
        if os.path.isdir(e_cache) and os.path.isfile(os.path.join(e_cache, "manifest.json")):
            check_res = subprocess.run(
                [sys.executable, env_check_script, "--check", e_cache],
                capture_output=True,
                text=True,
            )
            if check_res.returncode == 0:
                print(f"[CACHE HIT] Reusing staged env assets ({edition}, key={keys['env_key'][:12]})...")
                if os.path.exists(env_dst):
                    shutil.rmtree(env_dst)
                shutil.copytree(e_cache, env_dst)
                env_cached = True

    if not env_cached:
        print(f"[*] Staging env assets from {env_src} -> {env_dst}...")
        subprocess.check_call([bash_exe, os.path.join(project_root, "env", "build.sh"), "assets"], env=child_env)
        if os.path.exists(env_dst):
            shutil.rmtree(env_dst)
        shutil.copytree(env_src, env_dst)
        if cache_dir:
            _save_tree_to_cache(env_dst, os.path.join(cache_dir, "env"), keys["env_key"])
        print(f"[OK] Staged env assets.")

    print(f"[OK] Staged all assets into {assets_dir}")
    return assets_dir


def main():
    import argparse

    parser = argparse.ArgumentParser(description="Stage runtime, web, and env assets with edition-isolated caching.")
    parser.add_argument("staging_dir", nargs="?", default=os.path.join(PROJECT_ROOT, "build", "staging"))
    parser.add_argument("--no-bypass", "--nobypass", "--skip-gates", "--no-gates", "--standard", action="store_true", dest="no_bypass")
    parser.add_argument("--bypass", "--region-bypass", "--with-bypass", action="store_false", dest="no_bypass")
    parser.add_argument("--cache-dir", default=None)
    parser.add_argument("--clean", action="store_true")
    parser.add_argument("--dev-mode", action="store_true")
    parser.add_argument("--fast-build", action="store_true")
    parser.add_argument("--custom-prefix", default="")
    parser.add_argument("--project-root", default=PROJECT_ROOT)
    parser.add_argument("--print-keys", action="store_true")
    parser.set_defaults(no_bypass=(os.environ.get("NO_BYPASS") == "1") or (os.environ.get("SKIP_GATES") == "1"))

    args = parser.parse_args()
    if args.print_keys:
        keys = compute_build_cache_keys(
            project_root=args.project_root,
            no_bypass=args.no_bypass,
            dev_mode=args.dev_mode,
            fast_build=args.fast_build,
            custom_prefix=args.custom_prefix,
        )
        print(f"CACHE_EDITION={keys['edition']}")
        print(f"CACHE_NAMESPACE={keys['namespace']}")
        print(f"DEX_KEY={keys['dex_key']}")
        print(f"STAGE_KEY={keys['stage_key']}")
        print(f"ALIGNED_KEY={keys['aligned_key']}")
        return

    stage_assets(
        args.staging_dir,
        no_bypass=args.no_bypass,
        cache_dir=args.cache_dir,
        clean=args.clean,
        project_root=args.project_root,
        dev_mode=args.dev_mode,
    )


if __name__ == "__main__":
    main()

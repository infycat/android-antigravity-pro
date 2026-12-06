#!/usr/bin/env python3
"""
test_builder.py - Unit tests for modules/builder components.
"""
import unittest
import tempfile
import zipfile
import shutil
import sys
import os
import json
import hashlib
from unittest.mock import patch

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
BUILDER_DIR = os.path.dirname(TESTS_DIR)
MODULES_DIR = os.path.dirname(BUILDER_DIR)
sys.path.insert(0, BUILDER_DIR)
sys.path.insert(0, MODULES_DIR)
sys.path.insert(0, os.path.join(MODULES_DIR, "core", "manifest"))

import importlib.util
_spec_stage = importlib.util.spec_from_file_location("stage_assets_mod", os.path.join(BUILDER_DIR, "05_stage_assets.py"))
stage_assets_mod = importlib.util.module_from_spec(_spec_stage)
_spec_stage.loader.exec_module(stage_assets_mod)

import align
import manifest_builder
from runner import prepare_runtime


class TestBuilder(unittest.TestCase):

    def setUp(self):
        self.tmp_dir = tempfile.mkdtemp(prefix="test_builder_")

    def tearDown(self):
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def test_python_zipalign(self):
        raw_zip = os.path.join(self.tmp_dir, "raw.zip")
        aligned_zip = os.path.join(self.tmp_dir, "aligned.zip")

        # Create an unaligned zip with uncompressed entries of odd lengths
        with zipfile.ZipFile(raw_zip, "w") as z:
            z.writestr("test1.txt", "123", compress_type=zipfile.ZIP_STORED)
            z.writestr("test2.bin", "1234567", compress_type=zipfile.ZIP_STORED)
            z.writestr("compressed.dat", "Hello world compressed content", compress_type=zipfile.ZIP_DEFLATED)

        # Run pure Python 4-byte aligner
        ok = align.align_with_python(raw_zip, aligned_zip, alignment=4)
        self.assertTrue(ok)
        self.assertTrue(os.path.isfile(aligned_zip))

        # Inspect offsets in aligned zip
        with open(aligned_zip, "rb") as f:
            data = f.read()

        with zipfile.ZipFile(aligned_zip, "r") as z:
            self.assertIsNone(z.testzip(), "CRC-32 verification failed on aligned ZIP!")
            self.assertEqual(z.read("test1.txt"), b"123")
            self.assertEqual(z.read("test2.bin"), b"1234567")
            self.assertEqual(z.read("compressed.dat"), b"Hello world compressed content")
            for info in z.infolist():
                if info.compress_type == 0:
                    # In a local header: fixed 30 bytes + len(name) + len(extra)
                    # We verify data start offset is a multiple of 4
                    header_offset = info.header_offset
                    data_offset = header_offset + 30 + len(info.filename.encode("utf-8")) + len(info.extra)
                    self.assertEqual(data_offset % 4, 0, f"Entry {info.filename} at offset {data_offset} not 4-byte aligned!")

    def test_01_gen_config_build_dir(self):
        import subprocess
        project_root = os.path.abspath(os.path.join(BUILDER_DIR, "..", ".."))
        build_dir = os.path.join(self.tmp_dir, "build")
        cmd = [sys.executable, os.path.join(BUILDER_DIR, "01_gen_config.py"), build_dir]
        res = subprocess.run(cmd, capture_output=True, text=True, cwd=project_root)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertTrue(os.path.isfile(os.path.join(build_dir, "res", "values", "gen.xml")))
        self.assertTrue(os.path.isfile(os.path.join(build_dir, "gen", "com", "agy", "BuildConfig.java")))
        self.assertTrue(os.path.isfile(os.path.join(build_dir, "AndroidManifest.xml")))

    def test_02_r_java_overlay_and_dedup(self):
        import subprocess
        project_root = os.path.abspath(os.path.join(BUILDER_DIR, "..", ".."))
        tools_dir = os.path.join(project_root, "tools")
        android_jar = os.path.join(tools_dir, "android.jar")
        res_dir = os.path.join(project_root, "app", "src", "main", "res")

        # Test release mode (com.agy) -> single call
        build_dir = os.path.join(self.tmp_dir, "build_rel")
        cmd_cfg = [sys.executable, os.path.join(BUILDER_DIR, "01_gen_config.py"), build_dir]
        subprocess.run(cmd_cfg, check=True, cwd=project_root)
        gen_dir = os.path.join(build_dir, "gen")
        manifest = os.path.join(build_dir, "AndroidManifest.xml")
        overlay_res = os.path.join(build_dir, "res")

        cmd_r = ["bash", os.path.join(BUILDER_DIR, "02_r_java.sh"), gen_dir, manifest, res_dir, android_jar, overlay_res]
        res = subprocess.run(cmd_r, capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertNotIn("Generating fallback com.agy.R", res.stdout)
        self.assertTrue(os.path.isfile(os.path.join(gen_dir, "com", "agy", "R.java")))

        # Test dev mode (com.agy.dev) -> generates both com.agy.dev.R and fallback com.agy.R
        build_dir_dev = os.path.join(self.tmp_dir, "build_dev")
        subprocess.run(cmd_cfg[:2] + [build_dir_dev], check=True, cwd=project_root, env={**os.environ, "DEV_MODE": "1"})
        gen_dir_dev = os.path.join(build_dir_dev, "gen")
        manifest_dev = os.path.join(build_dir_dev, "AndroidManifest.xml")
        overlay_res_dev = os.path.join(build_dir_dev, "res")

        cmd_r_dev = ["bash", os.path.join(BUILDER_DIR, "02_r_java.sh"), gen_dir_dev, manifest_dev, res_dir, android_jar, overlay_res_dev]
        res_dev = subprocess.run(cmd_r_dev, capture_output=True, text=True)
        self.assertEqual(res_dev.returncode, 0, res_dev.stderr)
        self.assertIn("Generating fallback com.agy.R", res_dev.stdout)
        self.assertTrue(os.path.isfile(os.path.join(gen_dir_dev, "com", "agy", "R.java")))
        self.assertTrue(os.path.isfile(os.path.join(gen_dir_dev, "com", "agy", "dev", "R.java")))

    def test_03_and_04_compile_and_dex_argfile(self):
        import subprocess
        project_root = os.path.abspath(os.path.join(BUILDER_DIR, "..", ".."))
        tools_dir = os.path.join(project_root, "tools")
        android_jar = os.path.join(tools_dir, "android.jar")
        r8_jar = os.path.join(tools_dir, "r8.jar")

        build_dir = os.path.join(self.tmp_dir, "build_pipeline")
        subprocess.run([sys.executable, os.path.join(BUILDER_DIR, "01_gen_config.py"), build_dir], check=True, cwd=project_root)
        gen_dir = os.path.join(build_dir, "gen")
        manifest = os.path.join(build_dir, "AndroidManifest.xml")
        res_dir = os.path.join(project_root, "app", "src", "main", "res")
        overlay_res = os.path.join(build_dir, "res")
        subprocess.run(["bash", os.path.join(BUILDER_DIR, "02_r_java.sh"), gen_dir, manifest, res_dir, android_jar, overlay_res], check=True)

        obj_dir = os.path.join(build_dir, "obj")
        src_dir = os.path.join(project_root, "app", "src", "main", "java")
        cmd_comp = ["bash", os.path.join(BUILDER_DIR, "03_compile_java.sh"), obj_dir, gen_dir, src_dir, android_jar]
        res_comp = subprocess.run(cmd_comp, capture_output=True, text=True, env={**os.environ, "BUILD_DIR": build_dir})
        self.assertEqual(res_comp.returncode, 0, res_comp.stderr)
        self.assertTrue(os.path.isfile(os.path.join(build_dir, "java_sources.txt")))

        dex_dir = os.path.join(build_dir, "dex")
        cmd_dex = ["bash", os.path.join(BUILDER_DIR, "04_dex.sh"), dex_dir, obj_dir, r8_jar, android_jar, "24"]
        res_dex = subprocess.run(cmd_dex, capture_output=True, text=True, env={**os.environ, "BUILD_DIR": build_dir})
        self.assertEqual(res_dex.returncode, 0, res_dex.stderr)
        self.assertTrue(os.path.isfile(os.path.join(build_dir, "class_files.txt")))
        self.assertTrue(os.path.isfile(os.path.join(dex_dir, "classes.dex")))

    def _make_synthetic_project(self, root):
        files = {
            "config/app.env": b"PKG=com.agy\n",
            "app/src/main/AndroidManifest.xml": b"<manifest/>",
            "app/src/main/res/values/strings.xml": b"<resources/>",
            "app/src/main/java/com/agy/runtime/EmulatorCoreCompat.java": b"class EmulatorCoreCompat {}",
            "modules/builder/01_gen_config.py": b"#01",
            "modules/builder/02_r_java.sh": b"#02",
            "modules/builder/03_compile_java.sh": b"#03",
            "modules/builder/04_dex.sh": b"#04",
            "modules/builder/05_stage_assets.py": b"#05",
            "modules/builder/06_package.sh": b"#06",
            "modules/builder/align.py": b"#align",
            "modules/core/pristine/language_server.tar.gz": b"core-archive",
            "modules/patches/pipeline.py": b"#pipeline",
            "modules/runner/prepare_runtime.py": b"#runner",
            "web/main.js": b"//main",
            "web/patch_main.py": b"#patch",
            "web/build.sh": b"#!/bin/bash\n",
            "web/src.manifest": b"bundle iife out.js\nsrc/app.js\n",
            "web/src/app.js": b"console.log(1);\n",
            "env/build.sh": b"#!/bin/bash\n",
            "env/scripts/make_manifest.py": b"#env-manifest",
            "tools/android.jar": b"jar",
            "tools/r8.jar": b"r8",
            "tools/debug.keystore": b"keystore",
        }
        for rel, data in files.items():
            full = os.path.join(root, rel)
            os.makedirs(os.path.dirname(full), exist_ok=True)
            with open(full, "wb") as f:
                f.write(data)

    def test_05_edition_cache_key_isolation_and_invalidation(self):
        proj = os.path.join(self.tmp_dir, "proj")
        self._make_synthetic_project(proj)

        k_bypass = stage_assets_mod.compute_build_cache_keys(proj, no_bypass=False, dev_mode=False)
        k_std = stage_assets_mod.compute_build_cache_keys(proj, no_bypass=True, dev_mode=False)
        k_dev = stage_assets_mod.compute_build_cache_keys(proj, no_bypass=False, dev_mode=True)

        self.assertEqual(k_bypass["namespace"], "region-bypass_dev0")
        self.assertEqual(k_std["namespace"], "standard_dev0")
        self.assertEqual(k_dev["namespace"], "region-bypass_dev1")
        for field in ("dex_key", "runtime_key", "web_key", "env_key", "stage_key", "aligned_key"):
            self.assertNotEqual(k_bypass[field], k_std[field], f"{field} collided between bypass and standard")
            self.assertNotEqual(k_bypass[field], k_dev[field], f"{field} collided between dev0 and dev1")

        # Edit EmulatorCoreCompat.java -> dex_key & aligned_key change; runtime/web/env stay intact
        compat_path = os.path.join(proj, "app/src/main/java/com/agy/runtime/EmulatorCoreCompat.java")
        with open(compat_path, "wb") as f:
            f.write(b"class EmulatorCoreCompat { int v = 2; }")
        k_after_java = stage_assets_mod.compute_build_cache_keys(proj, no_bypass=False, dev_mode=False)
        self.assertNotEqual(k_bypass["dex_key"], k_after_java["dex_key"])
        self.assertNotEqual(k_bypass["aligned_key"], k_after_java["aligned_key"])
        self.assertEqual(k_bypass["runtime_key"], k_after_java["runtime_key"])
        self.assertEqual(k_bypass["web_key"], k_after_java["web_key"])
        self.assertEqual(k_bypass["env_key"], k_after_java["env_key"])

        # Edit web/src/app.js -> web_key, stage_key, aligned_key change; dex_key unchanged
        with open(os.path.join(proj, "web/src/app.js"), "wb") as f:
            f.write(b"console.log(2);\n")
        k_after_web = stage_assets_mod.compute_build_cache_keys(proj, no_bypass=False, dev_mode=False)
        self.assertNotEqual(k_after_java["web_key"], k_after_web["web_key"])
        self.assertNotEqual(k_after_java["stage_key"], k_after_web["stage_key"])
        self.assertNotEqual(k_after_java["aligned_key"], k_after_web["aligned_key"])
        self.assertEqual(k_after_java["dex_key"], k_after_web["dex_key"])

        # Edit tools/debug.keystore -> aligned_key changes
        with open(os.path.join(proj, "tools/debug.keystore"), "wb") as f:
            f.write(b"keystore-v2")
        k_after_ks = stage_assets_mod.compute_build_cache_keys(proj, no_bypass=False, dev_mode=False)
        self.assertNotEqual(k_after_web["aligned_key"], k_after_ks["aligned_key"])

    def test_06_prepare_runtime_cache_key_isolation(self):
        archive = os.path.join(self.tmp_dir, "archive.tar.gz")
        patches_dir = os.path.join(self.tmp_dir, "patches")
        os.makedirs(patches_dir)
        with open(archive, "wb") as f:
            f.write(b"pristine-bytes")
        with open(os.path.join(patches_dir, "p.py"), "wb") as f:
            f.write(b"v=1")

        ed_b, tag_b, sha_b = prepare_runtime.compute_cache_key(no_bypass=False, archive_path=archive, patches_dir=patches_dir)
        ed_n, tag_n, sha_n = prepare_runtime.compute_cache_key(no_bypass=True, archive_path=archive, patches_dir=patches_dir)
        self.assertEqual(ed_b, "bypass")
        self.assertEqual(ed_n, "nobypass")
        self.assertNotEqual(tag_b, tag_n)
        self.assertEqual(sha_b, prepare_runtime.TARGET_SHA_FULL)
        self.assertEqual(sha_n, prepare_runtime.TARGET_SHA_NO_BYPASS)

        with open(os.path.join(patches_dir, "p.py"), "wb") as f:
            f.write(b"v=2")
        _, tag_b2, _ = prepare_runtime.compute_cache_key(no_bypass=False, archive_path=archive, patches_dir=patches_dir)
        self.assertNotEqual(tag_b, tag_b2)

    def test_07_stage_assets_warm_hit_tamper_invalidation_and_clean(self):
        proj = os.path.join(self.tmp_dir, "proj_stage")
        self._make_synthetic_project(proj)
        # Write a real check script so env manifest check succeeds in unit test
        with open(os.path.join(proj, "env/scripts/make_manifest.py"), "w", encoding="utf-8") as f:
            f.write("import sys; sys.exit(0)\n")

        bypass_bytes = b"BYPASS_CORE_BYTES"
        bypass_sha = hashlib.sha256(bypass_bytes).hexdigest()
        nobypass_bytes = b"STANDARD_CORE_BYTES"
        nobypass_sha = hashlib.sha256(nobypass_bytes).hexdigest()

        calls = {"prepare": [], "subproc": []}

        def fake_prepare(dest_runtime_dir, no_bypass=False):
            calls["prepare"].append(no_bypass)
            bin_dir = os.path.join(dest_runtime_dir, "bin")
            os.makedirs(bin_dir, exist_ok=True)
            with open(os.path.join(bin_dir, "liblanguage_server.so"), "wb") as f:
                f.write(nobypass_bytes if no_bypass else bypass_bytes)
            manifest_builder.build_manifest(dest_runtime_dir, os.path.join(dest_runtime_dir, "manifest.json"))
            return True

        def fake_check_call(cmd, cwd=None, env=None):
            calls["subproc"].append(cmd[1])
            if cmd[1].endswith("web" + os.sep + "build.sh") or cmd[1].endswith("web/build.sh"):
                gen_dir = os.path.join(proj, "web", "generated")
                os.makedirs(gen_dir, exist_ok=True)
                with open(os.path.join(gen_dir, "main.js"), "w", encoding="utf-8") as f:
                    f.write("//built")
            elif cmd[1].endswith("env" + os.sep + "build.sh") or cmd[1].endswith("env/build.sh"):
                env_dist = os.path.join(proj, "env", "dist", "env")
                os.makedirs(env_dist, exist_ok=True)
                with open(os.path.join(env_dist, "manifest.json"), "w", encoding="utf-8") as f:
                    f.write('{"bundleId":"ok"}')

        staging = os.path.join(self.tmp_dir, "staging")
        cache_bypass = os.path.join(self.tmp_dir, "cache_bypass")
        cache_std = os.path.join(self.tmp_dir, "cache_std")

        with patch.object(prepare_runtime, "TARGET_SHA_FULL", bypass_sha), \
             patch.object(prepare_runtime, "TARGET_SHA_NO_BYPASS", nobypass_sha), \
             patch.object(prepare_runtime, "prepare", side_effect=fake_prepare), \
             patch.object(stage_assets_mod.subprocess, "check_call", side_effect=fake_check_call):
            # 1. Cold bypass stage
            stage_assets_mod.stage_assets(staging, no_bypass=False, cache_dir=cache_bypass, project_root=proj)
            self.assertEqual(calls["prepare"], [False])
            self.assertEqual(len(calls["subproc"]), 2)

            # 2. Warm bypass stage -> cache hit (0 prepare, 0 subproc)
            stage_assets_mod.stage_assets(staging, no_bypass=False, cache_dir=cache_bypass, project_root=proj)
            self.assertEqual(calls["prepare"], [False])
            self.assertEqual(len(calls["subproc"]), 2)

            # 3. Tamper cached runtime -> manifest_verifier catches it and rebuilds
            keys = stage_assets_mod.compute_build_cache_keys(proj, no_bypass=False)
            cached_so = os.path.join(cache_bypass, "runtime", keys["runtime_key"], "bin", "liblanguage_server.so")
            with open(cached_so, "wb") as f:
                f.write(b"TAMPERED!")
            stage_assets_mod.stage_assets(staging, no_bypass=False, cache_dir=cache_bypass, project_root=proj)
            self.assertEqual(calls["prepare"], [False, False])

            # 4. Standard edition uses isolated cache
            stage_assets_mod.stage_assets(staging, no_bypass=True, cache_dir=cache_std, project_root=proj)
            self.assertEqual(calls["prepare"], [False, False, True])

            # 5. --clean rebuilds
            stage_assets_mod.stage_assets(staging, no_bypass=False, cache_dir=cache_bypass, clean=True, project_root=proj)
            self.assertEqual(calls["prepare"], [False, False, True, False])


    def test_web_asset_filter_excludes_dev_cache_recursively_and_preserves_runtime(self):
        for source_kind in ("source", "old-cache"):
            src = os.path.join(self.tmp_dir, source_kind)
            dst = os.path.join(self.tmp_dir, source_kind + "-staged")
            paths = ["index.html", "generated/main.js", "workers/runtime.js", "LICENSE", "NOTICE", "__pycache__/patch.pyc", "generated/__pycache__/nested.pyc", "generated/scratch.pyc", "generated/scratch.pyo", "src/private.js", "tests/check.js", "patch_main.py"]
            for name in paths:
                path = os.path.join(src, name)
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with open(path, "w", encoding="utf-8") as f:
                    f.write(name)
            shutil.copytree(src, dst, ignore=stage_assets_mod.web_asset_ignore(src))
            for name in paths[:5]:
                self.assertTrue(os.path.isfile(os.path.join(dst, name)), name)
            for name in paths[5:]:
                self.assertFalse(os.path.exists(os.path.join(dst, name)), name)


if __name__ == "__main__":
    unittest.main()

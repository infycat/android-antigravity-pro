#!/usr/bin/env python3
"""Verify immutable r3/r4/r5 source snapshot entries without normalizing manifests."""

from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path, PurePosixPath


ROOT = Path(__file__).resolve().parents[1]
HEX_SHA256 = re.compile(r"^[0-9a-f]{64}$")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def safe_path(base: Path, relative: str) -> Path:
    parsed = PurePosixPath(relative)
    if parsed.is_absolute() or ".." in parsed.parts:
        raise ValueError(f"unsafe manifest path: {relative}")
    result = base.joinpath(*parsed.parts).resolve()
    if not result.is_relative_to(base.resolve()):
        raise ValueError(f"manifest path escapes snapshot: {relative}")
    return result


def entries_for(name: str, manifest: dict) -> tuple[Path, dict[str, dict]]:
    base = ROOT / name
    if name == "r3":
        if manifest.get("schemaVersion") != 1:
            raise ValueError("r3 schemaVersion changed; add an explicit adapter")
        entries = {entry["path"]: entry for entry in manifest["payloadEntries"]}
        expected_members = manifest.get("expectedZipMembers")
        actual_members = sum(path.is_file() for path in base.rglob("*"))
        if expected_members != actual_members:
            raise ValueError(
                f"r3 snapshot member count mismatch: expected {expected_members}, got {actual_members}"
            )
        export_hash = manifest.get("sourceManifestSHA256")
        export_path = base / "source" / "SOURCE_EXPORT.json"
        if not export_path.is_file() or sha256(export_path) != export_hash:
            raise ValueError("r3 source export manifest hash mismatch")
        return base, entries

    if name == "r4":
        if manifest.get("snapshot") != "r4-e00a36a5":
            raise ValueError("r4 snapshot identity changed; add an explicit adapter")
        return base / "source", manifest["codeFiles"]

    if name == "r5":
        if manifest.get("snapshot") != "r5-2a78213e":
            raise ValueError("r5 snapshot identity changed; add an explicit adapter")
        return base, manifest["codeFiles"]

    raise ValueError(f"unknown snapshot: {name}")


def verify(name: str) -> int:
    manifest_path = ROOT / name / "PACKAGE_MANIFEST.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
    base, entries = entries_for(name, manifest)
    if not entries:
        raise ValueError(f"{name} manifest has no payload entries")

    for relative, record in entries.items():
        path = safe_path(base, relative)
        if not path.is_file():
            raise ValueError(f"{name}: missing {relative}")
        actual_size = path.stat().st_size
        if actual_size != record.get("bytes"):
            raise ValueError(
                f"{name}: byte count mismatch for {relative}: "
                f"expected {record.get('bytes')}, got {actual_size}"
            )
        expected_hash = record.get("sha256")
        if not isinstance(expected_hash, str) or not HEX_SHA256.fullmatch(expected_hash):
            raise ValueError(f"{name}: invalid SHA-256 for {relative}")
        actual_hash = sha256(path)
        if actual_hash != expected_hash:
            raise ValueError(f"{name}: SHA-256 mismatch for {relative}")

    apk_hash = manifest.get("apkSHA256", manifest.get("apkSha256"))
    if apk_hash is not None and not HEX_SHA256.fullmatch(apk_hash):
        raise ValueError(f"{name}: invalid APK reference SHA-256")
    print(f"PASS {name}: {len(entries)} manifest entries verified; source bytes unchanged")
    return len(entries)


def main() -> int:
    total = 0
    try:
        for snapshot in ("r3", "r4", "r5"):
            total += verify(snapshot)
    except (OSError, KeyError, TypeError, ValueError, json.JSONDecodeError) as error:
        print(f"FAIL snapshot manifest verification: {error}", file=sys.stderr)
        return 1
    print(f"PASS all 3 snapshots: {total} entries verified")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

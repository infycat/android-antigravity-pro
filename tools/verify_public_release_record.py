#!/usr/bin/env python3
"""Validate committed public release metadata and its checksum sidecar (not the remote asset)."""
from __future__ import annotations
import hashlib, json, re
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
RECORD = ROOT / "docs/releases/20261207-5755f472/release.json"
SIDECAR = RECORD.parent / "Antigravity-Pro-v2.5.0-5755f472-android.apk.sha256"
HEX = re.compile(r"^[0-9a-f]{64}$")
def validate(record: dict, sidecar: bytes) -> None:
    apk = record.get("apk", {})
    name = apk.get("filename", "")
    digest = apk.get("sha256", "")
    if record.get("schemaVersion") != 1 or record.get("tag") != "v2.5.0-5755f472":
        raise ValueError("unexpected schema or release tag")
    if not re.fullmatch(r"Antigravity-Pro-v2\.5\.0-5755f472-android\.apk", name):
        raise ValueError("unexpected APK asset filename")
    if not HEX.fullmatch(digest) or not isinstance(apk.get("bytes"), int) or apk["bytes"] <= 0:
        raise ValueError("invalid APK size or SHA-256")
    expected = f"{digest}  {name}\n".encode("ascii")
    if sidecar != expected:
        raise ValueError("checksum sidecar content does not match release record")
    baseline = record.get("fixedBaseline", {})
    if baseline.get("candidate") != "2a78213e" or baseline.get("promoted") is not False:
        raise ValueError("fixed baseline must remain unchanged")
    checks = record.get("verification", {})
    if checks.get("savedAccountsRefreshed") != 5 or checks.get("http200Count") != 5 or checks.get("modelRequests") != 0:
        raise ValueError("unexpected acceptance summary")
    if not all(checks.get(k) is True for k in ("activeAccountPreserved", "savedAccountIdsPreserved", "activeAuthorizationFileUnchanged")):
        raise ValueError("account preservation evidence is incomplete")
    if not record.get("limitations") or any("Users\\user" in x or "C:\\" in x for x in record["limitations"]):
        raise ValueError("missing limitations or contains local paths")
def main() -> None:
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    validate(record, SIDECAR.read_bytes())
    print("PASS release metadata and checksum sidecar are internally consistent (remote APK not checked)")
if __name__ == "__main__": main()

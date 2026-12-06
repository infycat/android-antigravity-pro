"""Fail closed if an APK does not contain this checkout's verified bypass core."""
import hashlib
from pathlib import Path
import sys
import zipfile
EXPECTED = "427d898571875366fa5ab061916ed8715ca6f11a511641170d831cd647ee1669"
path = Path(sys.argv[1])
with zipfile.ZipFile(path) as archive:
    candidates = [n for n in archive.namelist() if n.endswith("/liblanguage_server.so")]
    if len(candidates) != 1:
        raise SystemExit("FAIL: ambiguous or missing core")
    digest = hashlib.sha256(archive.read(candidates[0])).hexdigest()
    if digest != EXPECTED:
        raise SystemExit("FAIL: core is not the verified bypass edition: " + digest)
print("PASS bypass core SHA256=" + digest)
print("APK=" + str(path.resolve()))
print("APK SHA256=" + hashlib.sha256(path.read_bytes()).hexdigest())

#!/usr/bin/env python3
"""Verify immutable r3/r4/r5 snapshots and schema-v2 r6 partial source."""
from __future__ import annotations
import hashlib, json, re, sys
from pathlib import Path, PurePosixPath
ROOT=Path(__file__).resolve().parents[1]
HEX_SHA256=re.compile(r"^[0-9a-f]{64}$")
def sha256(path:Path)->str:
 d=hashlib.sha256()
 with path.open("rb") as stream:
  for block in iter(lambda:stream.read(1024*1024),b""):d.update(block)
 return d.hexdigest()
def safe_path(base:Path,relative:str)->Path:
 parsed=PurePosixPath(relative)
 if parsed.is_absolute() or ".." in parsed.parts or relative!=parsed.as_posix():raise ValueError(f"unsafe manifest path: {relative}")
 result=base.joinpath(*parsed.parts).resolve()
 if not result.is_relative_to(base.resolve()):raise ValueError(f"manifest path escapes snapshot: {relative}")
 return result
def entries_for(name:str,manifest:dict)->tuple[Path,dict[str,dict]]:
 base=ROOT/name
 if name=="r3":
  if manifest.get("schemaVersion")!=1:raise ValueError("r3 schemaVersion changed; add an explicit adapter")
  entries={entry["path"]:entry for entry in manifest["payloadEntries"]}
  expected=manifest.get("expectedZipMembers");actual=sum(path.is_file() for path in base.rglob("*"))
  if expected!=actual:raise ValueError(f"r3 snapshot member count mismatch: expected {expected}, got {actual}")
  export_hash=manifest.get("sourceManifestSHA256");export_path=base/"source"/"SOURCE_EXPORT.json"
  if not export_path.is_file() or sha256(export_path)!=export_hash:raise ValueError("r3 source export manifest hash mismatch")
  return base,entries
 if name=="r4":
  if manifest.get("snapshot")!="r4-e00a36a5":raise ValueError("r4 snapshot identity changed; add an explicit adapter")
  return base/"source",manifest["codeFiles"]
 if name=="r5":
  if manifest.get("snapshot")!="r5-2a78213e":raise ValueError("r5 snapshot identity changed; add an explicit adapter")
  return base,manifest["codeFiles"]
 if name=="r6":
  if manifest.get("schemaVersion")!=2 or manifest.get("snapshot")!="r6-e4392687":raise ValueError("r6 schema or snapshot identity mismatch")
  if manifest.get("kind")!="incremental-partial-source" or manifest.get("baseSnapshot")!="r5-2a78213e":raise ValueError("r6 base snapshot mismatch")
  if manifest.get("baselineApkSha256")!="2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea" or manifest.get("fullApkBuildSource") is not False:raise ValueError("r6 baseline/full-build declaration mismatch")
  records=manifest.get("entries")
  if not isinstance(records,list) or not records:raise ValueError("r6 entries are required")
  entries={entry["path"]:entry for entry in records}
  if len(entries)!=len(records):raise ValueError("r6 duplicate entries")
  roles={"source","test","tooling","documentation","license","notice"}
  for entry in records:
   if entry.get("role") not in roles or not isinstance(entry.get("licenseExpression"),str) or not entry["licenseExpression"]:raise ValueError("r6 entry role/licenseExpression missing")
  actual={x.relative_to(base).as_posix() for x in base.rglob("*") if x.is_file() and x.name!="PACKAGE_MANIFEST.json"}
  if actual!=set(entries):raise ValueError("r6 payload does not match manifest entries")
  return base,entries
 raise ValueError(f"unknown snapshot: {name}")
def verify(name:str)->int:
 manifest_path=ROOT/name/("PACKAGE_MANIFEST.json")
 manifest=json.loads(manifest_path.read_text(encoding="utf-8-sig"));base,entries=entries_for(name,manifest)
 if not entries:raise ValueError(f"{name} manifest has no payload entries")
 for relative,record in entries.items():
  path=safe_path(base,relative)
  if not path.is_file():raise ValueError(f"{name}: missing {relative}")
  if path.stat().st_size!=record.get("bytes"):raise ValueError(f"{name}: byte count mismatch for {relative}")
  expected=record.get("sha256")
  if not isinstance(expected,str) or not HEX_SHA256.fullmatch(expected):raise ValueError(f"{name}: invalid SHA-256 for {relative}")
  if sha256(path)!=expected:raise ValueError(f"{name}: SHA-256 mismatch for {relative}")
 apk_hash=manifest.get("apkSHA256",manifest.get("apkSha256"))
 if apk_hash is not None and not HEX_SHA256.fullmatch(apk_hash):raise ValueError(f"{name}: invalid APK reference SHA-256")
 print(f"PASS {name}: {len(entries)} manifest entries verified; source bytes unchanged")
 return len(entries)
def main()->int:
 total=0
 try:
  for snapshot in ("r3","r4","r5","r6"):total+=verify(snapshot)
 except (OSError,KeyError,TypeError,ValueError,json.JSONDecodeError) as error:
  print(f"FAIL snapshot manifest verification: {error}",file=sys.stderr);return 1
 print(f"PASS all 4 snapshots: {total} entries verified")
 return 0
if __name__=="__main__":raise SystemExit(main())

#!/usr/bin/env python3
"""Validate committed Public Pre-release metadata and local sidecars, not remote APK bytes."""
from __future__ import annotations
import json,re,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
HEX=re.compile(r"^[0-9a-f]{64}$")
def validate(record:dict,sidecar:bytes)->None:
 version=record.get("version","");candidate=record.get("candidate","")
 if record.get("schemaVersion")!=1 or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+",version) or not re.fullmatch(r"[0-9a-f]{8}",candidate):raise ValueError("invalid release schema/version/candidate")
 if record.get("tag")!=f"v{version}-{candidate}" or record.get("releaseType")!="public-prerelease-preview" or record.get("stableRelease") is not False:raise ValueError("release must be an explicitly non-stable Public Pre-release")
 apk=record.get("apk",{});name=apk.get("filename","");digest=apk.get("sha256","")
 if name!=f"Antigravity-Pro-v{version}-{candidate}-android.apk":raise ValueError("unexpected APK asset filename")
 if not HEX.fullmatch(digest) or type(apk.get("bytes")) is not int or apk["bytes"]<=0:raise ValueError("invalid APK size or SHA-256")
 if sidecar!=f"{digest}  {name}\n".encode("ascii"):raise ValueError("checksum sidecar content does not match release record")
 baseline=record.get("fixedBaseline",{})
 if baseline.get("candidate")!="2a78213e" or baseline.get("sha256")!="2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea" or baseline.get("promoted") is not False:raise ValueError("fixed baseline must remain unchanged")
 limits=record.get("limitations")
 if not isinstance(limits,list) or not limits or any("Users\\user" in x or "C:\\" in x for x in limits):raise ValueError("missing limitations or contains local paths")
 if candidate=="5755f472":
  checks=record.get("verification",{})
  if checks.get("savedAccountsRefreshed")!=5 or checks.get("http200Count")!=5 or checks.get("modelRequests")!=0:raise ValueError("previous candidate acceptance summary is incomplete")
  if not all(checks.get(k) is True for k in ("activeAccountPreserved","savedAccountIdsPreserved","activeAuthorizationFileUnchanged")):raise ValueError("previous candidate account-preservation evidence is incomplete")
 if candidate=="e4392687":
  checks=record.get("verification",{})
  expected={"apkSha256":"PASS","bypassCore":"PASS","apkHygiene":"PASS_0_ERRORS","nodeTests":"PASS_207_OF_207","javaTestsExitCode":0,"publicReleaseTests":"PASS_9_OF_9","sourceExportExitCode":0,"sourceCheckoutExitCode":0}
  if any(checks.get(k)!=v for k,v in expected.items()):raise ValueError("e439 verification summary mismatch")
  if checks.get("previousXiaomi11TResult")!="developer-reported-not-retested-this-round":raise ValueError("previous-device-report provenance must be explicit")
def main()->int:
 records=sorted((ROOT/"docs/releases").glob("*/release.json"))
 if not records:print("FAIL no public release records",file=sys.stderr);return 1
 try:
  for path in records:
   record=json.loads(path.read_text(encoding="utf-8"));name=record.get("apk",{}).get("filename","")
   sidecar=path.parent/(name+".sha256");validate(record,sidecar.read_bytes())
   print(f"PASS {record['tag']}: metadata and sidecar are consistent (remote APK bytes not checked)")
 except (OSError,KeyError,TypeError,ValueError,json.JSONDecodeError) as error:
  print(f"FAIL public release record: {error}",file=sys.stderr);return 1
 return 0
if __name__=="__main__":raise SystemExit(main())

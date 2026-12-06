import json, unittest
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import verify_public_release_record as check
ROOT=Path(__file__).resolve().parents[2]
RECORDS=sorted((ROOT/"docs/releases").glob("*/release.json"))
def load(path):
 record=json.loads(path.read_text(encoding="utf-8"));sidecar=(path.parent/(record["apk"]["filename"]+".sha256")).read_bytes()
 return record,sidecar
class ReleaseRecordTests(unittest.TestCase):
 def test_all_current_release_records(self):
  self.assertGreaterEqual(len(RECORDS),2)
  for path in RECORDS:
   with self.subTest(tag=path.parent.name):
    record,sidecar=load(path);check.validate(record,sidecar)
 def test_rejects_wrong_sidecar_filename_or_hash(self):
  for path in RECORDS:
   record,sidecar=load(path)
   with self.subTest(tag=record["tag"]),self.assertRaises(ValueError):check.validate(record,sidecar.replace(record["candidate"].encode(),b"wrongxxx",1))
 def test_rejects_baseline_promotion(self):
  for path in RECORDS:
   record,sidecar=load(path);record["fixedBaseline"]["promoted"]=True
   with self.subTest(tag=record["tag"]),self.assertRaises(ValueError):check.validate(record,sidecar)
 def test_rejects_unexpected_asset_name(self):
  for path in RECORDS:
   record,sidecar=load(path);record["apk"]["filename"]="internal-region-bypass.apk"
   with self.subTest(tag=record["tag"]),self.assertRaises(ValueError):check.validate(record,sidecar)
 def test_rejects_stable_promotion(self):
  for path in RECORDS:
   record,sidecar=load(path);record["stableRelease"]=True
   with self.subTest(tag=record["tag"]),self.assertRaises(ValueError):check.validate(record,sidecar)
if __name__=="__main__":unittest.main()

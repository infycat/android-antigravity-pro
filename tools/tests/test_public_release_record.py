import json, unittest
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import verify_public_release_record as check
ROOT=Path(__file__).resolve().parents[2]
RECORD=ROOT/"docs/releases/20261207-5755f472/release.json"
SIDECAR=RECORD.parent/"Antigravity-Pro-v2.5.0-5755f472-android.apk.sha256"
class ReleaseRecordTests(unittest.TestCase):
    def setUp(self):
        self.record=json.loads(RECORD.read_text(encoding="utf-8")); self.sidecar=SIDECAR.read_bytes()
    def test_current_record(self): check.validate(self.record,self.sidecar)
    def test_rejects_wrong_sidecar_filename_or_hash(self):
        with self.assertRaises(ValueError): check.validate(self.record,self.sidecar.replace(b"5755f472",b"wrongxxx"))
    def test_rejects_baseline_promotion(self):
        self.record["fixedBaseline"]["promoted"]=True
        with self.assertRaises(ValueError): check.validate(self.record,self.sidecar)
    def test_rejects_unexpected_asset_name(self):
        self.record["apk"]["filename"]="internal-region-bypass.apk"
        with self.assertRaises(ValueError): check.validate(self.record,self.sidecar)
if __name__=="__main__": unittest.main()

import io,tarfile,tempfile,unittest,zipfile,importlib.util,warnings
from pathlib import Path
s=importlib.util.spec_from_file_location('hygiene',Path(__file__).with_name('verify_public_apk_hygiene.py'));h=importlib.util.module_from_spec(s);s.loader.exec_module(h)
class HygieneTests(unittest.TestCase):
 def setUp(self):self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup);self.apk=Path(self.temp.name)/'fixture.apk'
 def scan(self,entries):
  with warnings.catch_warnings():
   warnings.simplefilter('ignore',UserWarning)
   with zipfile.ZipFile(self.apk,'w') as z:
    for name,data in entries:z.writestr(name,data)
  return h.scan(self.apk)
 def test_normal_artifact(self):self.assertEqual(self.scan([('assets/file.txt',b'fixture')])['status'],'PASS')
 def test_signing_key_rejected(self):self.assertEqual(self.scan([('assets/release.jks',b'synthetic')])['status'],'FAIL')
 def test_user_vault_rejected(self):self.assertEqual(self.scan([('assets/accounts.vault.enc',b'synthetic')])['status'],'FAIL')
 def test_nested_token_file_rejected(self):
  b=io.BytesIO()
  with tarfile.open(fileobj=b,mode='w:gz') as t:
   info=tarfile.TarInfo('home/.gemini/jetski-standalone-oauth-token');info.size=4;t.addfile(info,io.BytesIO(b'fake'))
  result=self.scan([('assets/bootstrap.tar.gz',b.getvalue())]);self.assertEqual(result['status'],'FAIL');self.assertEqual(result['nestedArchiveEntries'],1)
 def test_archive_traversal_rejected(self):self.assertEqual(self.scan([('../fixture.txt',b'fake')])['status'],'FAIL')
 def test_duplicate_entries_rejected(self):self.assertEqual(self.scan([('assets/a',b'one'),('assets/a',b'two')])['status'],'FAIL')
if __name__=='__main__':unittest.main()

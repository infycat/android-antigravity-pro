import hashlib,json,tempfile,unittest,importlib.util,subprocess,os
from pathlib import Path
s=importlib.util.spec_from_file_location('exporter',Path(__file__).with_name('export_public_source.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class ExportTests(unittest.TestCase):
 def setUp(self):
  self.t=tempfile.TemporaryDirectory();self.addCleanup(self.t.cleanup);self.p=Path(self.t.name);self.src=self.p/'source';self.src.mkdir();self.policy=self.p/'policy.json';self.out=self.p/'export'
 def policy_for(self,name='src/main.js',data=b'export const example=1;'):
  f=self.src/name;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(data)
  self.doc={'schemaVersion':1,'mode':'partial-source-review','files':[{'path':name,'sha256':hashlib.sha256(data).hexdigest()}]};self.save();return f
 def save(self):self.policy.write_text(json.dumps(self.doc))
 def test_exports_exact_allowlist_and_never_git_history(self):
  self.policy_for();(self.src/'unlisted.txt').write_text('not approved');r=m.export(self.src,self.policy,self.out);self.assertEqual(len(r['files']),1);self.assertFalse((self.out/'unlisted.txt').exists());self.assertFalse(r['published'])
 def test_hash_drift_prevents_any_export(self):
  f=self.policy_for();f.write_text('changed');self.assertRaises(ValueError,m.export,self.src,self.policy,self.out);self.assertFalse(self.out.exists())
 def test_never_overwrites_existing_output(self):
  self.policy_for();self.out.mkdir();(self.out/'keep').write_text('preserve');self.assertRaises(ValueError,m.export,self.src,self.policy,self.out);self.assertEqual((self.out/'keep').read_text(),'preserve')
 def test_denies_private_names_and_native_assets(self):
  for path in ['tools/debug.keystore','core/lib.so','src/signing.json','dist/a.js','src/native_model_assets.js','src/seasonal_renderer.js','.git/config','src/../main.js','C:/x.js','/x.js','src\\x.js']:
   with self.subTest(path=path):self.assertRaises(ValueError,m.checked_relative,path)
 def test_binary_cannot_hide_behind_text_extension(self):
  self.policy_for(data=b'\x7fELFbinary');self.assertRaises(ValueError,m.export,self.src,self.policy,self.out)
 def test_known_token_is_rejected_without_printing_value(self):
  self.policy_for(data=('const token="ya29.'+'x'*40+'";').encode());self.assertRaisesRegex(ValueError,'google-token needs review',m.export,self.src,self.policy,self.out)
 def test_personal_path_and_mail_rejected(self):
  for data in [b'path=C:/'+b'Users/RealPerson/private',b'person@'+b'gmail.com']:
   with self.subTest(data=data):self.policy_for(data=data);self.assertRaises(ValueError,m.export,self.src,self.policy,self.out)
 def test_case_collision_rejected(self):
  self.policy_for();self.doc['files'].append(dict(self.doc['files'][0],path='SRC/main.js'));self.save();self.assertRaises(ValueError,m.export,self.src,self.policy,self.out)
 def test_output_inside_source_rejected(self):
  self.policy_for();self.assertRaises(ValueError,m.export,self.src,self.policy,self.src/'out')
 def test_output_alias_traversal_is_rejected(self):
  self.policy_for();self.doc['files'][0]['outputPath']='../escape.js';self.save();self.assertRaises(ValueError,m.export,self.src,self.policy,self.out)
 def test_synthetic_exception_cannot_exempt_production_token(self):
  token='ya29.'+'x'*40;self.policy_for(data=('const token="'+token+'";').encode());self.doc['files'][0]['reviewedSyntheticTokenHashes']=[hashlib.sha256(token.encode()).hexdigest()];self.save();self.assertRaises(ValueError,m.export,self.src,self.policy,self.out)
 def test_approved_public_contact_is_only_allowed_in_public_docs(self):
  self.policy_for('README.md',b'Contact: publisher@'+b'gmail.com');self.doc['files'][0]['approvedPublicContactEmails']=['publisher@'+'gmail.com'];self.save();m.export(self.src,self.policy,self.out)
 def test_contact_exception_cannot_exempt_application_data(self):
  self.policy_for('src/main.js',b'publisher@'+b'gmail.com');self.doc['files'][0]['approvedPublicContactEmails']=['publisher@'+'gmail.com'];self.save();self.assertRaises(ValueError,m.export,self.src,self.policy,self.out)
 def test_symlink_rejected(self):
  f=self.policy_for();outside=self.p/'outside.js';outside.write_text('private');f.unlink()
  try:f.symlink_to(outside)
  except OSError:
   if os.name!='nt':raise
   # Windows junctions need no symlink privilege; prove the real outside-root path denial.
   folder=self.p/'outside-folder';folder.mkdir();(folder/'main.js').write_text('private')
   link=self.src/'linked';q=subprocess.run(['cmd','/c','mklink','/J',str(link),str(folder)],capture_output=True)
   if q.returncode:raise AssertionError('Cannot create filesystem-indirection fixture')
   self.doc['files'][0]['path']='linked/main.js';self.save()
  self.assertRaises(ValueError,m.export,self.src,self.policy,self.out)
 def annotated(self):
  self.doc['modificationNotices']='client-derivative-v1';self.save();return m.export(self.src,self.policy,self.out)
 def test_notice_copy_and_two_hashes_preserve_private_source(self):
  data=b'export const example=1;';f=self.policy_for(data=data);r=self.annotated();out=(self.out/'src/main.js').read_bytes();self.assertIn(m.MODIFICATION_NOTICE.encode(),out);self.assertEqual(f.read_bytes(),data);self.assertTrue(out.endswith(data));self.assertEqual(r['files'][0]['sourceSHA256'],m.sha(data));self.assertEqual(r['files'][0]['sha256'],m.sha(out));self.assertNotEqual(m.sha(data),m.sha(out))
 def test_script_shebang_cookie_and_crlf_remain_valid(self):
  data=b'#!/usr/bin/env python3\r\n# coding: utf-8\r\nx = 1\r\n';self.policy_for('tools/example.py',data);self.annotated();out=(self.out/'tools/example.py').read_bytes();self.assertTrue(out.startswith(b'#!/usr/bin/env python3\r\n# coding: utf-8\r\n# Modified'));compile(out,'exported.py','exec');self.assertTrue(out.endswith(b'x = 1\r\n'))
 def test_xml_declaration_stays_first(self):
  import xml.etree.ElementTree as ET
  self.policy_for('app/manifest.xml',b'<?xml version="1.0" encoding="utf-8"?>\n<manifest/>');self.annotated();out=(self.out/'app/manifest.xml').read_bytes();self.assertTrue(out.startswith(b'<?xml'));self.assertEqual(ET.fromstring(out).tag,'manifest');self.assertIn(b'<!-- Modified',out)
 def test_bom_stays_first(self):
  data=b'\xef\xbb\xbfconst x=1;';self.policy_for(data=data);self.annotated();out=(self.out/'src/main.js').read_bytes();self.assertTrue(out.startswith(b'\xef\xbb\xbf/* Modified'));self.assertTrue(out.endswith(b'const x=1;'))
 def test_license_is_not_annotated(self):
  data=b'License text retained exactly.\n';self.policy_for('LICENSE',data);self.annotated();self.assertEqual((self.out/'LICENSE').read_bytes(),data)
 def test_unknown_notice_mode_fails_before_output(self):
  self.policy_for();self.doc['modificationNotices']='unreviewed-free-form';self.save();self.assertRaises(ValueError,m.export,self.src,self.policy,self.out);self.assertFalse(self.out.exists())
 def test_json_is_not_rewritten_as_invalid_commented_json(self):
  self.policy_for('config/example.json',b'{"value":1}');self.doc['modificationNotices']='client-derivative-v1';self.save();self.assertRaisesRegex(ValueError,'syntax-compatible',m.export,self.src,self.policy,self.out);self.assertFalse(self.out.exists())
 def test_notice_modes_use_format_comments(self):
  for name,expected in [('A.java',b'/*'),('a.mjs',b'/*'),('README.md',b'> '),('config.env',b'# '),('source.manifest',b'# '),('build.ps1',b'# ')]:
   with self.subTest(name=name):self.assertTrue(m.with_modification_notice(Path(name),b'body\n').startswith(expected))
 def test_annotation_keeps_existing_text_size_limit(self):
  data=b'//'+b'x'*(2*1024*1024-2);self.policy_for(data=data);self.doc['modificationNotices']='client-derivative-v1';self.save();self.assertRaisesRegex(ValueError,'exceeds text bound',m.export,self.src,self.policy,self.out);self.assertFalse(self.out.exists())
 def test_javascript_hashbang_stays_first_and_parses(self):
  import shutil
  node=shutil.which('node');self.assertIsNotNone(node,'Node is required for actual syntax verification')
  for suffix in ['.js','.mjs']:
   with self.subTest(suffix=suffix):
    data=b'#!/usr/bin/env node\nconsole.log("synthetic");\n';rel=Path('fixture'+suffix);out=m.with_modification_notice(rel,data);self.assertTrue(out.startswith(b'#!/usr/bin/env node\n/* Modified'));f=self.p/rel;f.write_bytes(out);q=subprocess.run([node,'--check',str(f)],capture_output=True);self.assertEqual(q.returncode,0,q.stderr)
if __name__=='__main__':unittest.main()

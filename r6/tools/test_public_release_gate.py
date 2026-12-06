import json,tempfile,unittest,importlib.util,zipfile
from pathlib import Path
s=importlib.util.spec_from_file_location('gate',Path(__file__).with_name('verify_public_release.py'));g=importlib.util.module_from_spec(s);s.loader.exec_module(g)
class GateTests(unittest.TestCase):
 def setUp(self):
  self.t=tempfile.TemporaryDirectory();self.addCleanup(self.t.cleanup);self.root=Path(self.t.name);self.apk=self.root/'fixture.apk';
  with zipfile.ZipFile(self.apk,'w') as z:z.writestr('assets/fixture.bin',b'fixture')
  self.sha=g.digest(self.apk);self.manifest=self.root/'manifest.json';self.d={'candidate':{'path':str(self.apk),'sha256':self.sha},'package':'com.agy.pro','channel':'direct-apk','serial':'127.0.0.1:16384','generationRequests':0,'baselinePromotion':False,'publicUpload':False,'gates':{},'redistributedAssets':[{'name':'fixture','licenseStatus':'VERIFIED','licenseEvidence':None,'apkEntries':['assets/fixture.bin']}]}
  for gate in g.GATES:
   p=self.root/(gate+'.json');p.write_text(json.dumps({'status':'PASS','gate':gate,'generationRequests':0,'serial':'127.0.0.1:16384','candidateSHA256':self.sha}));self.d['gates'][gate]={'status':'PASS','receipts':[{'path':str(p),'sha256':g.digest(p)}]}
  self.d['schemaVersion']=2;self.d['publisher']={'name':'Synthetic fixture only','support':'https://fixture.invalid/support'};self.d['signingCertificateSHA256']='a'*64
  def add(name,body):
   path=self.root/(name+'.json');path.write_text(json.dumps(body));return {'path':str(path),'sha256':g.digest(path)}
  self.d['offlineSigningBackup']=add('backup',{'status':'PASS','offlineStorage':True,'restoreSignatureMatch':True,'certificateSHA256':'a'*64})
  self.d['termsCompatibility']=add('terms',{'status':'PASS','candidateSHA256':self.sha,'termsURL':'https://antigravity.google/terms/','accessMode':'official-supported-interface','unmodifiedHarness':True,'directEntitlementsInThirdPartySoftware':False,'rawModelProxy':False})
  self.d['sbom']=add('sbom',{'status':'PASS','candidateSHA256':self.sha,'entries':[{'path':'assets/fixture.bin','sha256':__import__('hashlib').sha256(b'fixture').hexdigest()}]})
  self.d['redistributedAssets'][0]['licenseEvidence']=add('license',{'status':'PASS','candidateSHA256':self.sha,'assetName':'fixture','licenseExpression':'Apache-2.0','source':'https://fixture.invalid/source','apkEntries':['assets/fixture.bin'],'redistributionApproved':True,'noticeRequirementsReviewed':True})
 def verify(self):self.manifest.write_text(json.dumps(self.d));return g.verify(self.manifest)
 def test_complete_synthetic_evidence(self):self.assertEqual(self.verify()['status'],'PASS')
 def test_missing_gate_fails(self):del self.d['gates']['PUB-05'];self.assertEqual(self.verify()['status'],'FAIL')
 def test_tampered_receipt_fails(self):(self.root/'PUB-01.json').write_text('{}');self.assertEqual(self.verify()['status'],'FAIL')
 def test_candidate_binding_fails(self):
  p=self.root/'PUB-02.json';p.write_text(json.dumps({'status':'PASS','candidateSHA256':'0'*64}));self.d['gates']['PUB-02']['receipts'][0]['sha256']=g.digest(p);self.assertEqual(self.verify()['status'],'FAIL')
 def test_unresolved_asset_fails(self):self.d['redistributedAssets'][0]['licenseStatus']='UNKNOWN';self.assertEqual(self.verify()['status'],'FAIL')
 def test_wrong_device_and_promotion_fail(self):self.d['serial']='physical-device';self.d['baselinePromotion']=True;self.assertEqual(self.verify()['status'],'FAIL')
 def test_missing_offline_backup_fails(self):self.d['offlineSigningBackup']='PENDING';self.assertEqual(self.verify()['status'],'FAIL')
 def test_missing_publisher_fails(self):self.d.pop('publisher');self.assertEqual(self.verify()['status'],'FAIL')
 def test_missing_terms_compatibility_fails(self):self.d.pop('termsCompatibility');self.assertEqual(self.verify()['status'],'FAIL')
 def test_direct_third_party_entitlements_fail(self):
  p=self.root/'terms.json';r=json.loads(p.read_text());r['directEntitlementsInThirdPartySoftware']=True;p.write_text(json.dumps(r));self.d['termsCompatibility']['sha256']=g.digest(p);self.assertEqual(self.verify()['status'],'FAIL')
 def test_modified_runtime_without_written_authorization_fails(self):
  p=self.root/'terms.json';r=json.loads(p.read_text());r['unmodifiedHarness']=False;p.write_text(json.dumps(r));self.d['termsCompatibility']['sha256']=g.digest(p);self.assertEqual(self.verify()['status'],'FAIL')
 def test_license_string_is_not_evidence(self):self.d['redistributedAssets'][0]['licenseEvidence']='trust me';self.assertEqual(self.verify()['status'],'FAIL')
 def test_missing_license_file_fails(self):self.d['redistributedAssets'][0]['licenseEvidence']['path']='absent.json';self.assertEqual(self.verify()['status'],'FAIL')
 def test_uncovered_packaged_bytes_fail(self):self.d['redistributedAssets'][0]['apkEntries']=[];self.assertEqual(self.verify()['status'],'FAIL')
 def test_tampered_inventory_fails(self):(self.root/'sbom.json').write_text('{}');self.assertEqual(self.verify()['status'],'FAIL')
 def test_wrong_gate_receipt_fails(self):self.d['gates']['PUB-02']['receipts']=self.d['gates']['PUB-01']['receipts'];self.assertEqual(self.verify()['status'],'FAIL')
 def test_wrong_backup_certificate_fails(self):self.d['signingCertificateSHA256']='b'*64;self.assertEqual(self.verify()['status'],'FAIL')
 def test_receipt_generation_boundary_fails(self):
  p=self.root/'PUB-04.json';r=json.loads(p.read_text());r['generationRequests']=1;p.write_text(json.dumps(r));self.d['gates']['PUB-04']['receipts'][0]['sha256']=g.digest(p);self.assertEqual(self.verify()['status'],'FAIL')
 def test_relative_candidate_path_is_manifest_relative(self):self.d['candidate']['path']='fixture.apk';self.assertEqual(self.verify()['status'],'PASS')
 def local_backup(self):
  import base64
  encrypted=self.root/'signing.agybak';encrypted.write_text(json.dumps({'metadata':{'format':'agy-local-signing-backup-v1','protection':'DPAPI-CurrentUser+AES-256-GCM','certificateSHA256':'a'*64},'nonce':base64.b64encode(b'n'*12).decode(),'ciphertext':base64.b64encode(b'c'*32).decode(),'protectedKey':base64.b64encode(b'w'*32).decode()}))
  body={'status':'PASS','backupMode':'local-dpapi-current-user','offlineStorage':False,'encrypted':True,'encryptionAlgorithm':'AES-256-GCM','keyProtection':'Windows-DPAPI-CurrentUser','restoreSignatureMatch':True,'independentRestoreVerified':True,'originalSigningFilesUnchanged':True,'ciphertextTamperRejected':True,'sameWindowsAccountEnvironmentRequired':True,'certificateSHA256':'a'*64,'encryptedBackup':{'path':str(encrypted),'sha256':g.digest(encrypted)}}
  backup=self.root/'local-backup.json';backup.write_text(json.dumps(body));self.d['signingBackupPolicy']='local-encrypted-dpapi-v1';self.d['signingBackup']={'path':str(backup),'sha256':g.digest(backup)};return backup,encrypted
 def change_local(self,key,value):
  backup,_=self.local_backup();r=json.loads(backup.read_text());r[key]=value;backup.write_text(json.dumps(r));self.d['signingBackup']['sha256']=g.digest(backup)
 def test_explicit_local_backup_policy_passes_without_offline_claim(self):self.local_backup();self.assertEqual(self.verify()['status'],'PASS')
 def test_local_policy_does_not_weaken_legacy_default(self):self.local_backup();self.d.pop('signingBackupPolicy');self.d['offlineSigningBackup']=self.d['signingBackup'];self.assertEqual(self.verify()['status'],'FAIL')
 def test_unknown_backup_policy_fails(self):self.local_backup();self.d['signingBackupPolicy']='anything';self.assertEqual(self.verify()['status'],'FAIL')
 def test_local_missing_backup_fails(self):self.local_backup();self.d.pop('signingBackup');self.assertEqual(self.verify()['status'],'FAIL')
 def test_local_false_offline_claim_fails(self):self.change_local('offlineStorage',True);self.assertEqual(self.verify()['status'],'FAIL')
 def test_local_missing_independent_restore_fails(self):self.change_local('independentRestoreVerified',False);self.assertEqual(self.verify()['status'],'FAIL')
 def test_local_unchanged_original_required(self):self.change_local('originalSigningFilesUnchanged',False);self.assertEqual(self.verify()['status'],'FAIL')
 def test_local_wrong_certificate_fails(self):self.change_local('certificateSHA256','b'*64);self.assertEqual(self.verify()['status'],'FAIL')
 def test_local_ciphertext_tamper_fails(self):
  _,encrypted=self.local_backup();encrypted.write_text('{}');self.assertEqual(self.verify()['status'],'FAIL')
 def test_local_missing_ciphertext_file_fails(self):
  _,encrypted=self.local_backup();encrypted.unlink();self.assertEqual(self.verify()['status'],'FAIL')
 def test_local_invalid_framing_fails(self):
  backup,encrypted=self.local_backup();e=json.loads(encrypted.read_text());e['nonce']='!';encrypted.write_text(json.dumps(e));r=json.loads(backup.read_text());r['encryptedBackup']['sha256']=g.digest(encrypted);backup.write_text(json.dumps(r));self.d['signingBackup']['sha256']=g.digest(backup);self.assertEqual(self.verify()['status'],'FAIL')
if __name__=='__main__':unittest.main()

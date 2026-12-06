"""Offline fail-closed public release evidence gate. Never publishes or promotes."""
import argparse,hashlib,json,re,zipfile
from pathlib import Path
GATES=tuple('PUB-%02d'%n for n in range(1,8))
def digest(p):
 h=hashlib.sha256()
 with p.open('rb') as f:
  for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
 return h.hexdigest()
def verify_signing_backup(policy, backup, certificate, read_receipt, check):
 if policy=='offline-required-v1':
  if backup:
   check(backup.get('status')=='PASS' and backup.get('offlineStorage') is True and backup.get('restoreSignatureMatch') is True and backup.get('certificateSHA256')==certificate,'offline signing backup/restoration not verified for this certificate')
  return
 if policy!='local-encrypted-dpapi-v1':
  check(False,'unknown signing backup policy');return
 if not backup:return
 required=(backup.get('status')=='PASS' and backup.get('backupMode')=='local-dpapi-current-user'
  and backup.get('offlineStorage') is False and backup.get('encrypted') is True
  and backup.get('encryptionAlgorithm')=='AES-256-GCM' and backup.get('keyProtection')=='Windows-DPAPI-CurrentUser'
  and backup.get('restoreSignatureMatch') is True and backup.get('independentRestoreVerified') is True
  and backup.get('originalSigningFilesUnchanged') is True and backup.get('ciphertextTamperRejected') is True
  and backup.get('sameWindowsAccountEnvironmentRequired') is True and backup.get('certificateSHA256')==certificate)
 check(required,'local encrypted backup/restoration evidence incomplete')
 encrypted=read_receipt(backup.get('encryptedBackup'),'encrypted signing backup bytes')
 if encrypted:
  import base64
  metadata=encrypted.get('metadata',{})
  check(metadata.get('format')=='agy-local-signing-backup-v1' and metadata.get('protection')=='DPAPI-CurrentUser+AES-256-GCM' and metadata.get('certificateSHA256')==certificate,'encrypted backup format/certificate mismatch')
  try:
   nonce=base64.b64decode(encrypted['nonce'],validate=True);ciphertext=base64.b64decode(encrypted['ciphertext'],validate=True);wrapped=base64.b64decode(encrypted['protectedKey'],validate=True)
   check(len(nonce)==12 and len(ciphertext)>16 and bool(wrapped),'encrypted backup framing invalid')
  except (ValueError,TypeError,KeyError):check(False,'encrypted backup framing invalid')


def verify(manifest):
 manifest=Path(manifest).resolve();d=json.loads(manifest.read_text(encoding='utf-8-sig'));errors=[]
 def check(ok,message):
  if not ok:errors.append(message)
 def receipt(ref,label):
  if not isinstance(ref,dict) or not isinstance(ref.get('path'),str) or not re.fullmatch('[0-9a-f]{64}',str(ref.get('sha256',''))):
   check(False,label+' structured evidence reference missing');return None
  p=Path(ref['path']);p=p if p.is_absolute() else manifest.parent/p
  if not p.is_file():check(False,label+' evidence file missing');return None
  if digest(p)!=ref['sha256']:check(False,label+' evidence hash mismatch');return None
  try:r=json.loads(p.read_text(encoding='utf-8-sig'))
  except (ValueError,OSError):check(False,label+' structured JSON evidence unreadable');return None
  if not isinstance(r,dict):check(False,label+' JSON object required');return None
  return r
 candidate=Path(d['candidate']['path'])
 candidate=(candidate if candidate.is_absolute() else manifest.parent/candidate).resolve()
 check(candidate.is_file(),'candidate missing')
 if candidate.is_file():check(digest(candidate)==d['candidate']['sha256'],'candidate hash mismatch')
 check(d.get('package')=='com.agy.pro','independent public package required')
 check(d.get('channel')=='direct-apk','unapproved channel')
 check(d.get('generationRequests')==0,'zero-generation evidence required')
 check(d.get('baselinePromotion') is False and d.get('publicUpload') is False,'promotion/public upload forbidden in this gate')
 check(d.get('serial')=='127.0.0.1:16384','MuMu-only validation required')
 check(d.get('schemaVersion')==2,'release evidence schemaVersion2 required')
 publisher=d.get('publisher',{})
 check(isinstance(publisher,dict) and bool(str(publisher.get('name','')).strip()) and bool(re.fullmatch(r'https://[^\s]+|mailto:[^\s@]+@[^\s@]+',str(publisher.get('support','')))),'publisher name and support contact missing')
 certificate=d.get('signingCertificateSHA256','')
 check(bool(re.fullmatch('[0-9a-f]{64}',certificate)),'public signing certificate fingerprint missing')
 policy=d.get('signingBackupPolicy','offline-required-v1')
 reference=d.get('signingBackup') if policy=='local-encrypted-dpapi-v1' else d.get('offlineSigningBackup')
 backup=receipt(reference,'local encrypted signing backup' if policy=='local-encrypted-dpapi-v1' else 'offline signing backup')
 verify_signing_backup(policy,backup,certificate,receipt,check)
 terms=receipt(d.get('termsCompatibility'),'service terms compatibility')
 if terms:
  check(terms.get('status')=='PASS' and terms.get('candidateSHA256')==d['candidate']['sha256'],'service terms evidence candidate binding/status invalid')
  check(terms.get('termsURL')=='https://antigravity.google/terms/','official service terms source missing')
  mode=terms.get('accessMode')
  if mode=='official-supported-interface':
   check(terms.get('unmodifiedHarness') is True and terms.get('directEntitlementsInThirdPartySoftware') is False and terms.get('rawModelProxy') is False,'official supported-interface terms conditions not met')
  elif mode=='written-vendor-authorization':
   authorization=receipt(terms.get('writtenAuthorization'),'written service authorization')
   if authorization:
    check(authorization.get('status')=='PASS' and authorization.get('candidateSHA256')==d['candidate']['sha256'] and authorization.get('scope')=='public-redistribution-and-third-party-access','written authorization does not cover this candidate and use')
  else:
   check(False,'service access mode is not proven permitted')
 inventory=receipt(d.get('sbom'),'APK inventory');members={}
 if inventory:
  check(inventory.get('status')=='PASS' and inventory.get('candidateSHA256')==d['candidate']['sha256'],'APK inventory candidate binding/status invalid')
  try:
   with zipfile.ZipFile(candidate) as apk:
    entries=apk.infolist();check(len({i.filename for i in entries})==len(entries),'duplicate APK entry')
    for info in entries:
     if not info.is_dir():
      h=hashlib.sha256()
      with apk.open(info) as src:
       for block in iter(lambda:src.read(1024*1024),b''):h.update(block)
      members[info.filename]=h.hexdigest()
   declared={x['path']:x['sha256'] for x in inventory.get('entries',[])}
   check(len(declared)==len(inventory.get('entries',[])) and declared==members,'APK inventory does not exactly cover packaged bytes')
  except (OSError,ValueError,KeyError,zipfile.BadZipFile):check(False,'APK inventory unreadable/invalid')
 for gate in GATES:
  entry=d.get('gates',{}).get(gate,{})
  check(entry.get('status')=='PASS',gate+' not PASS')
  receipts=entry.get('receipts',[]);check(bool(receipts),gate+' evidence missing')
  for ref in receipts:
   r=receipt(ref,gate)
   if r:
    check(r.get('status')=='PASS',gate+' receipt not PASS')
    check(r.get('gate')==gate,gate+' receipt belongs to another gate')
    check(r.get('candidateSHA256')==d['candidate']['sha256'],gate+' receipt bound to another candidate')
    check(r.get('generationRequests')==0 and r.get('serial')=='127.0.0.1:16384',gate+' receipt generation/device boundary invalid')
 covered=set()
 for asset in d.get('redistributedAssets',[]):
  check(asset.get('licenseStatus')=='VERIFIED',asset.get('name','asset')+' license unresolved')
  evidence=receipt(asset.get('licenseEvidence'),asset.get('name','asset')+' license')
  paths=asset.get('apkEntries',[])
  check(isinstance(paths,list) and bool(paths),asset.get('name','asset')+' packaged coverage missing')
  if evidence:
   check(evidence.get('status')=='PASS' and evidence.get('redistributionApproved') is True and bool(evidence.get('licenseExpression')) and bool(evidence.get('source')),'license verification incomplete: '+asset.get('name','asset'))
   check(evidence.get('candidateSHA256')==d['candidate']['sha256'],'license evidence belongs to another candidate')
   check(evidence.get('assetName')==asset.get('name'),'license evidence belongs to another asset')
   check(isinstance(paths,list) and evidence.get('apkEntries')==paths,'license evidence packaged coverage mismatch')
   check(bool(evidence.get('noticeRequirementsReviewed')),'license notice obligations not reviewed')
  if isinstance(paths,list):
   for path in paths:
    check(path in members,'license coverage not in APK: '+str(path));check(path not in covered,'overlapping asset coverage: '+str(path));covered.add(path)
 check(bool(d.get('redistributedAssets')),'asset provenance inventory missing')
 check(bool(members) and covered==set(members),'license inventory does not cover every APK file')
 return {'status':'FAIL' if errors else 'PASS','candidateSHA256':d['candidate']['sha256'],'errors':errors,'promoted':False,'published':False}
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--manifest',required=True);p.add_argument('--output',required=True);a=p.parse_args()
 try:r=verify(a.manifest)
 except (OSError,ValueError,KeyError,TypeError) as e:r={'status':'FAIL','errors':['Malformed or unreadable evidence: '+str(e)],'promoted':False,'published':False}
 out=Path(a.output)
 if out.exists():raise SystemExit('Evidence output exists; use a fresh path')
 out.parent.mkdir(parents=True,exist_ok=True)
 with out.open('x',encoding='utf-8') as dst:dst.write(json.dumps(r,indent=2))
 print(json.dumps(r));raise SystemExit(0 if r['status']=='PASS' else 1)

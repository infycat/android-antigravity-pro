"""Offline packaging hygiene. Finds forbidden user/signing files, never prints values."""
import argparse,hashlib,io,json,re,tarfile,zipfile
from pathlib import Path
FORBIDDEN=re.compile(r'(?i)(?:^|/)(?:[^/]*\.(?:jks|keystore)|signing\.json|client_secret[^/]*\.json|accounts(?:\.vault\.enc|-summary\.json)|jetski-standalone-oauth-token|\.agy-gateway-capability|system-prompts(?:-history)?\.json|id_(?:rsa|ed25519)|[^/]*\.p12)$')
MAX_ARCHIVE=256*1024*1024
def scan(apk):
 errors=[];nested=0;count=0;h=hashlib.sha256()
 with open(apk,'rb') as f:
  for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
 def namecheck(name):
  normalized=name.replace('\\','/')
  if FORBIDDEN.search(normalized):errors.append('Forbidden packaged filename: '+normalized)
  if normalized.startswith('/') or '..' in normalized.split('/'):errors.append('Unsafe archive name: '+normalized)
 with zipfile.ZipFile(apk) as z:
  names=set()
  for item in z.infolist():
   if item.filename in names:errors.append('Duplicate APK filename')
   names.add(item.filename);namecheck(item.filename);count+=not item.is_dir()
   if item.filename.endswith(('.tar.gz','.tgz')):
    if item.file_size>MAX_ARCHIVE:errors.append('Nested archive exceeds inspection bound');continue
    data=z.read(item)
    with tarfile.open(fileobj=io.BytesIO(data),mode='r:gz') as t:
     total=0
     for entry in t:
      nested+=1;total+=entry.size;namecheck(entry.name)
      if total>1024*1024*1024 or nested>50000:raise ValueError('Nested inventory bound exceeded')
 return {'status':'FAIL' if errors else 'PASS','candidateSHA256':h.hexdigest(),'apkFiles':count,'nestedArchiveEntries':nested,'errors':errors,'scope':'filename/privacy-packaging-only; not a complete secret scan or license audit'}
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--apk',required=True);p.add_argument('--output',required=True);a=p.parse_args();out=Path(a.output)
 if out.exists():raise SystemExit('Output exists; choose fresh evidence')
 try:r=scan(a.apk)
 except (ValueError,OSError,zipfile.BadZipFile,tarfile.TarError) as e:r={'status':'FAIL','errors':['Malformed or unreadable artifact: '+type(e).__name__]}
 out.parent.mkdir(parents=True,exist_ok=True)
 with out.open('x',encoding='utf-8') as f:json.dump(r,f,indent=2)
 print(json.dumps(r));raise SystemExit(0 if r['status']=='PASS' else 1)

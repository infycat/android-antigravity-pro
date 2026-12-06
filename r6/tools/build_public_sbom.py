"""Byte inventory, not a redistribution/license approval. Never extracts APK files."""
import argparse,hashlib,json,zipfile
from pathlib import Path
def inventory(path):
 path=Path(path);h=hashlib.sha256()
 with path.open('rb') as src:
  for block in iter(lambda:src.read(1024*1024),b''):h.update(block)
 entries=[]
 with zipfile.ZipFile(path) as apk:
  infos=apk.infolist()
  if len({i.filename for i in infos})!=len(infos):raise ValueError('Duplicate APK entry')
  for info in sorted(infos,key=lambda x:x.filename):
   if info.is_dir():continue
   sha=hashlib.sha256()
   with apk.open(info) as src:
    for block in iter(lambda:src.read(1024*1024),b''):sha.update(block)
   entries.append({'path':info.filename,'size':info.file_size,'sha256':sha.hexdigest()})
 return {'status':'PASS','schemaVersion':1,'kind':'packaged-byte-inventory-not-license-approval','candidateSHA256':h.hexdigest(),'entries':entries}
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--apk',required=True);p.add_argument('--output',required=True);a=p.parse_args();out=Path(a.output)
 if out.exists():raise SystemExit('Output exists; choose a fresh evidence file')
 data=inventory(a.apk);out.parent.mkdir(parents=True,exist_ok=True)
 with out.open('x',encoding='utf-8') as dst:json.dump(data,dst,indent=2)
 print(json.dumps({'status':'PASS','entries':len(data['entries']),'candidateSHA256':data['candidateSHA256'],'licenseApproval':False}))

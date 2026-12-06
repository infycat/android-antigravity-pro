"""Export a hash-reviewed allowlist; optional fixed modification notices affect copies only."""
import argparse,hashlib,json,re,stat,zipfile
from pathlib import Path,PurePosixPath

DENIED_PARTS={'.git','.private','.aws','.codex','.cursor','build','dist','generated','pristine','bootstrap','glibc','node_modules','__pycache__'}
ALLOWED_SUFFIXES={'.java','.js','.mjs','.py','.ps1','.sh','.json','.xml','.md','.env','.manifest','.txt'}
DENIED_NAMES={'signing.json','accounts-summary.json','system-prompts.json','system-prompts-history.json','oauth.json','jetski-standalone-oauth-token','native_model_assets.js','seasonal_renderer.js','gen.xml'}
RULES=[('private-key',r'-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----'),('google-token',r'\bya29\.[A-Za-z0-9_-]{20,}'),('google-key',r'\bAIza[A-Za-z0-9_-]{30,}'),('github-token',r'\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})'),('aws-key',r'\b(?:AKIA|ASIA)[A-Z0-9]{16}\b'),('personal-windows-path',r'(?i)C:(?:[/\\]+)Users(?:[/\\]+)(?!Public\b|Example\b|USERNAME\b|<)[^/\\\s"\x27]+'),('personal-email',r'(?i)\b[A-Z0-9._%+-]+@(?:gmail|outlook|hotmail|yahoo|qq|163)\.[A-Z]{2,}\b')]

def sha(b):return hashlib.sha256(b).hexdigest()
def checked_relative(value):
 if not isinstance(value,str) or not value or '\\' in value or ':' in value:raise ValueError('Noncanonical path')
 p=PurePosixPath(value)
 if p.is_absolute() or value!=p.as_posix() or any(x in ('.','..','') for x in value.split('/')):raise ValueError('Unsafe path')
 if any(x.lower() in DENIED_PARTS for x in p.parts) or p.name.lower() in DENIED_NAMES:raise ValueError('Private/binary source path forbidden: '+value)
 if p.name not in {'LICENSE','NOTICE'} and p.suffix.lower() not in ALLOWED_SUFFIXES:raise ValueError('Unapproved file type: '+value)
 return p

def inspect(source,entry):
 rel=checked_relative(entry.get('path'));target=source.joinpath(*rel.parts)
 if any(p.is_symlink() for p in [target,*target.parents] if p!=source.parent):raise ValueError('Symlink forbidden: '+str(rel))
 if not target.is_file() or not target.resolve().is_relative_to(source):raise ValueError('File missing/outside source: '+str(rel))
 if target.stat().st_size>2*1024*1024:raise ValueError('Source file exceeds text bound: '+str(rel))
 data=target.read_bytes()
 if sha(data)!=entry.get('sha256'):raise ValueError('Source changed after allowlist review: '+str(rel))
 try:text=data.decode('utf-8-sig')
 except UnicodeError:raise ValueError('Non-UTF8 input: '+str(rel))
 if '\0' in text or data.startswith((b'MZ',b'PK\x03\x04',b'\x7fELF')):raise ValueError('Binary disguised as text: '+str(rel))
 for label,pattern in RULES:
  scanned=text
  if label=='personal-email' and (str(rel).startswith('docs/public/') or rel.name.startswith('README')):
   for email in entry.get('approvedPublicContactEmails',[]):
    if not isinstance(email,str) or not re.fullmatch(r'[^\s@]+@[^\s@]+',email):raise ValueError('Invalid approved contact')
    scanned=scanned.replace(email,'PUBLIC_CONTACT')
  matches=list(re.finditer(pattern,scanned))
  fixture_path='/tests/' in '/'+str(rel) or '/java_tests/src/' in '/'+str(rel)
  if label=='google-token' and fixture_path:
   approved=entry.get('reviewedSyntheticTokenHashes',[])
   matches=[v for v in matches if sha(v.group().encode()) not in approved]
  if matches:raise ValueError(label+' needs review in '+str(rel))
 return rel,data

MODIFICATION_NOTICE_MODE='client-derivative-v1'
MODIFICATION_NOTICE='Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution.'

def with_modification_notice(rel,data):
 """Insert a fixed, syntax-compatible statement while preserving the original bytes."""
 if rel.name in {'LICENSE','NOTICE'}:return data
 bom=b'\xef\xbb\xbf' if data.startswith(b'\xef\xbb\xbf') else b''
 raw=data[len(bom):];newline=b'\r\n' if b'\r\n' in raw else b'\n';message=MODIFICATION_NOTICE.encode('ascii')
 suffix=rel.suffix.lower();position=0
 if suffix in {'.java','.js','.mjs'}:
  notice=b'/* '+message+b' */'+newline
  if suffix in {'.js','.mjs'} and raw.startswith(b'#!'):
   end=raw.find(b'\n');position=end+1 if end>=0 else len(raw)
 elif suffix=='.md':notice=b'> '+message+newline+newline
 elif suffix=='.xml':
  notice=b'<!-- '+message+b' -->'+newline
  if raw.startswith(b'<?xml'):
   position=raw.find(b'?>',0,512)
   if position<0:raise ValueError('Malformed XML declaration for modification notice')
   position+=2
   if raw[position:position+len(newline)]==newline:position+=len(newline)
 elif suffix in {'.py','.sh','.ps1','.env','.manifest'}:
  notice=b'# '+message+newline;lines=raw.splitlines(keepends=True)
  if lines and lines[0].startswith(b'#!'):position=len(lines[0])
  if suffix=='.py':
   for index,line in enumerate(lines[:2]):
    if re.match(br'[ \t\f]*#.*?coding[:=][ \t]*[-\w.]+',line):position=max(position,sum(map(len,lines[:index+1])))
 else:raise ValueError('No syntax-compatible modification notice for '+str(rel))
 if position and raw[:position][-1:] not in (b'\n',b'\r'):notice=newline+notice
 result=bom+raw[:position]+notice+raw[position:]
 if len(result)>2*1024*1024:raise ValueError('Annotated source exceeds text bound: '+str(rel))
 return result


def export(source,policy,destination):
 source=Path(source).resolve();destination=Path(destination).absolute()
 if destination.exists() or destination.is_symlink():raise ValueError('Destination must be new')
 if destination.resolve().is_relative_to(source) or source.is_relative_to(destination.resolve()):raise ValueError('Export must be separate from source')
 d=json.loads(Path(policy).read_text(encoding='utf-8-sig'))
 if d.get('schemaVersion')!=1 or d.get('mode')!='partial-source-review' or not isinstance(d.get('files'),list) or not d['files']:raise ValueError('Exact reviewed allowlist required')
 notice_mode=d.get('modificationNotices')
 if notice_mode not in (None,MODIFICATION_NOTICE_MODE):raise ValueError('Unknown modification notice policy')
 names=[e.get('outputPath',e.get('path')) for e in d['files']]
 for name in names:checked_relative(name)
 if len(set(str(x).casefold() for x in names))!=len(names):raise ValueError('Duplicate/case-colliding paths')
 material=[]
 for e in d['files']:
  rel=checked_relative(e.get('outputPath',e['path']));original_data=inspect(source,e)[1]
  data=with_modification_notice(rel,original_data) if notice_mode else original_data
  material.append((rel,data,e['path'],sha(original_data)))
 destination.mkdir(parents=True,exist_ok=False)
 entries=[]
 for rel,data,original,source_sha in sorted(material,key=lambda x:str(x[0])):
  out=destination.joinpath(*rel.parts);out.parent.mkdir(parents=True,exist_ok=True);out.write_bytes(data)
  if out.suffix in {'.sh','.py'}:out.chmod(out.stat().st_mode|stat.S_IXUSR)
  entries.append({'path':str(rel),'sourcePath':original,'sourceSHA256':source_sha,'bytes':len(data),'sha256':sha(data)})
 receipt={'status':'PASS_SOURCE_EXPORT_WITH_MODIFICATION_NOTICES_NOT_RELEASE_APPROVAL' if notice_mode else 'PASS_EXACT_SOURCE_EXPORT_NOT_RELEASE_APPROVAL','modificationNotices':notice_mode or 'none','schemaVersion':1,'mode':'partial-source-review','files':entries,'containsGitHistory':False,'containsNativeBinaries':False,'published':False,'limitations':['Pattern scan is not an exhaustive secret detector','Per-component ownership/license review and full APK acceptance remain independent gates','This partial source export does not contain upstream core/runtime or extracted desktop assets']}
 manifest=destination/'SOURCE_EXPORT.json'
 manifest.write_text(json.dumps(receipt,indent=2),encoding='utf-8')
 return dict(receipt,sourceManifestSHA256=sha(manifest.read_bytes()))

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--source',required=True);p.add_argument('--policy',required=True);p.add_argument('--output',required=True);a=p.parse_args()
 try:r=export(a.source,a.policy,a.output)
 except (OSError,ValueError,TypeError,KeyError) as e:print(json.dumps({'status':'FAIL','error':str(e)}));return 1
 print(json.dumps({'status':r['status'],'fileCount':len(r['files']),'published':False,'sourceManifestSHA256':r['sourceManifestSHA256']}));return 0
if __name__=='__main__':raise SystemExit(main())

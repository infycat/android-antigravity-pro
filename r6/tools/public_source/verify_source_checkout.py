"""Check a pinned source export using this separately trusted tool; never publish."""
import argparse,hashlib,json,os,re,shutil,stat,subprocess,sys
from pathlib import Path,PurePosixPath
OMITTED_TESTS={'desktop_visuals.test.mjs':'requires license-held native icons/seasonal renderer','profile_plan_badge.test.mjs':'requires withheld upstream web/main.js','pro_workbench_m4.test.mjs':'requires withheld upstream and generated main.js','orchestrator_recovery.test.mjs':'requires withheld generated main.js'}
EXPORT_STATUSES={'PASS_EXACT_SOURCE_EXPORT_NOT_RELEASE_APPROVAL','PASS_SOURCE_EXPORT_WITH_MODIFICATION_NOTICES_NOT_RELEASE_APPROVAL'}

def _indirect(path):
 return path.is_symlink() or bool(getattr(path.lstat(),'st_file_attributes',0)&getattr(stat,'FILE_ATTRIBUTE_REPARSE_POINT',0x400))

def _checked_inputs(root,expected):
 if not isinstance(expected,str) or not re.fullmatch(r'[0-9a-fA-F]{64}',expected):raise ValueError('EXPECTED_MANIFEST_PIN_REQUIRED')
 manifest=root/'SOURCE_EXPORT.json'
 if _indirect(manifest) or manifest.stat().st_size>4*1024*1024:raise ValueError('INVALID_SOURCE_MANIFEST_FILE')
 raw=manifest.read_bytes()
 if hashlib.sha256(raw).hexdigest()!=expected.lower():raise ValueError('MANIFEST_PIN_MISMATCH')
 d=json.loads(raw.decode('utf-8-sig'))
 if not isinstance(d,dict) or d.get('schemaVersion')!=1 or d.get('mode')!='partial-source-review' or d.get('status') not in EXPORT_STATUSES:raise ValueError('INVALID_SOURCE_MANIFEST_SCHEMA')
 entries=d.get('files')
 if not isinstance(entries,list) or not 1<=len(entries)<=10000:raise ValueError('EMPTY_OR_INVALID_SOURCE_FILE_LIST')
 verified={};seen=set();total=0
 for entry in entries:
  if not isinstance(entry,dict):raise ValueError('INVALID_SOURCE_ENTRY')
  name=entry.get('path');digest=entry.get('sha256');size=entry.get('bytes')
  if not isinstance(name,str) or not name or ':' in name or '\\' in name or any(ord(c)<32 for c in name):raise ValueError('INVALID_SOURCE_PATH')
  rel=PurePosixPath(name)
  if rel.is_absolute() or name!=rel.as_posix() or any(p in ('.','..','') for p in name.split('/')) or name.casefold() in seen:raise ValueError('DUPLICATE_OR_UNSAFE_SOURCE_PATH')
  seen.add(name.casefold())
  if not isinstance(digest,str) or not re.fullmatch(r'[0-9a-f]{64}',digest) or type(size) is not int or not 0<=size<=2*1024*1024:raise ValueError('INVALID_SOURCE_HASH_OR_SIZE')
  path=root.joinpath(*rel.parts);walk=path
  while walk!=root:
   if _indirect(walk):raise ValueError('INDIRECT_SOURCE_INPUT')
   walk=walk.parent
  if not path.is_file() or not path.resolve().is_relative_to(root) or path.stat().st_size!=size:raise ValueError('MISSING_OR_REDIRECTED_SOURCE_INPUT')
  total+=size
  if total>256*1024*1024:raise ValueError('SOURCE_BYTE_BOUND_EXCEEDED')
  if hashlib.sha256(path.read_bytes()).hexdigest()!=digest:raise ValueError('SOURCE_HASH_MISMATCH')
  verified[name]=path
 # Never collect executable inputs independently of the checked manifest.
 for base in [root/'web/src',root/'web/tests']:
  if not base.exists():continue
  if _indirect(base):raise ValueError('INDIRECT_SOURCE_DIRECTORY')
  for directory,dirs,files in os.walk(base,followlinks=False):
   for name in dirs+files:
    path=Path(directory)/name
    if _indirect(path):raise ValueError('INDIRECT_SOURCE_DIRECTORY')
    if path.is_file() and path.suffix in ('.js','.mjs') and path.relative_to(root).as_posix() not in verified:raise ValueError('UNLISTED_JAVASCRIPT_INPUT')
 return verified

def run(root,output,expected_manifest_sha256=None):
 root=Path(root).resolve();errors=[]
 report={'status':'FAIL','scope':'partial-source-only','errors':errors,'stages':[],'unavailableTests':OMITTED_TESTS,'fullAPKAcceptance':False,'published':False,'manifestIntegrityPinned':False,'publisherAuthenticated':False,'testConcurrency':1,'limits':['Use a separately trusted checker and expected manifest hash from an approved export/release record.','A pinned manifest does not sandbox test code or independently authenticate its publisher.']}
 def checked():
  try:return _checked_inputs(root,expected_manifest_sha256)
  except (ValueError,OSError,KeyError,TypeError,UnicodeError) as error:
   text=str(error);errors.append(text if re.fullmatch('[A-Z_]+',text) else 'SOURCE_INPUT_ERROR_'+type(error).__name__);return None
 inputs=checked()
 if inputs is None:return report
 report['manifestIntegrityPinned']=True
 node=shutil.which('node')
 if not node:errors.append('NODE_REQUIRED');return report
 js=[p for name,p in sorted(inputs.items()) if name.startswith('web/src/') and p.suffix in ('.js','.mjs')]
 for p in js:
  q=subprocess.run([node,'--check',str(p)],cwd=root,capture_output=True,text=True)
  if q.returncode:errors.append('JS_SYNTAX_FAILED')
 report['syntaxFileCount']=len(js)
 if errors or checked() is None:return report
 omitted={'web/tests/'+name for name in OMITTED_TESTS}
 tests=[str(p) for name,p in sorted(inputs.items()) if name.startswith('web/tests/') and name.endswith('.test.mjs') and name not in omitted]
 if not tests:errors.append('SOURCE_TESTS_REQUIRED');return report
 q=subprocess.run([node,'--test','--test-concurrency=1',*tests],cwd=root,capture_output=True,text=True)
 log=Path(output).with_suffix('.node-tests.log');log.write_text(q.stdout+q.stderr,encoding='utf-8')
 report['stages'].append({'name':'available-web-regressions','suiteFiles':len(tests),'exitStatus':q.returncode,'log':log.name})
 if q.returncode:errors.append('SOURCE_REGRESSION_FAILED')
 checked()
 report['status']='PASS_AVAILABLE_SOURCE_CHECKS_NOT_FULL_PRODUCT' if not errors else 'FAIL'
 return report

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--root',default=str(Path(__file__).resolve().parents[2]));p.add_argument('--manifest-sha256',required=True);p.add_argument('--output',required=True);a=p.parse_args();out=Path(a.output)
 if out.exists():raise SystemExit('Output must be new')
 result=run(a.root,out,a.manifest_sha256);out.write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps(result));raise SystemExit(bool(result['errors']))

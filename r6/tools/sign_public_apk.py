"""Sign an independent public APK using only external private configuration."""
import argparse,json,os,re,subprocess
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
LEGACY_CERT='dc94104620d7ca6f8f2c4000ec159c7ae50b39038ff51130957cdbdcb5771a12'
def validate(config,root=ROOT):
    c=json.loads(Path(config).read_text(encoding='utf-8'))
    for key in ['keystore','storePasswordFile','keyPasswordFile']:
        p=Path(c[key]).resolve()
        if p.is_relative_to(root.resolve()) or not p.is_file() or Path(c[key]).is_symlink():
            raise ValueError('Signing inputs must be regular files outside the repository: '+key)
        c[key]=str(p)
    if not c.get('alias') or c['alias']=='androiddebugkey':raise ValueError('Dedicated release alias required')
    expected=c.get('certificateSHA256','').lower()
    if len(expected)!=64 or any(x not in '0123456789abcdef' for x in expected) or expected==LEGACY_CERT:raise ValueError('Dedicated expected release certificate required')
    jar=Path(c['apksignerJar']).resolve()
    if not jar.is_file():raise ValueError('Missing apksigner jar')
    c['apksignerJar']=str(jar);return c

def sign(config,source,output):
    c=validate(config);source=Path(source).resolve();output=Path(output).resolve()
    if output.exists() or output.is_relative_to(ROOT/'dist/verified'):raise ValueError('Public output must be new and outside fixed releases')
    output.parent.mkdir(parents=True,exist_ok=True);tmp=output.with_name(output.name+'.signing')
    if tmp.exists():raise ValueError('Signing staging path already exists')
    java=c.get('java','java');base=[java,'-jar',c['apksignerJar']]
    try:
        subprocess.run(base+['sign','--ks',c['keystore'],'--ks-key-alias',c['alias'],'--ks-pass','file:'+c['storePasswordFile'],'--key-pass','file:'+c['keyPasswordFile'],'--out',str(tmp),str(source)],check=True,capture_output=True,text=True)
        q=subprocess.run(base+['verify','--verbose','--print-certs',str(tmp)],check=True,capture_output=True,text=True)
        digests=re.findall(r'^Signer #\d+ certificate SHA-256 digest: ([0-9a-fA-F]{64})$',q.stdout,re.MULTILINE)
        if digests != [c['certificateSHA256'].lower()] or 'CN=Android Debug' in q.stdout:raise ValueError('Unexpected or debug signing certificate')
        os.rename(tmp,output);print('PASS: dedicated public signature verified; secrets not logged')
    finally:
        if tmp.exists():tmp.unlink()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--config',required=True);p.add_argument('--input',required=True);p.add_argument('--output',required=True);a=p.parse_args()
    try:sign(a.config,a.input,a.output)
    except subprocess.CalledProcessError as e:raise SystemExit('Public signing failed; exit '+str(e.returncode)+' (secret-bearing tool output withheld)')

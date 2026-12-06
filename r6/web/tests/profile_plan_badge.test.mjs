import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'../..');
const python=`import importlib.util,contextlib,io,json,re
from pathlib import Path
p=Path('web/patch_main.py');s=importlib.util.spec_from_file_location('patch',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
with contextlib.redirect_stdout(io.StringIO()): out=m._patch_account_pro_badge(Path('web/main.js').read_text(encoding='utf-8'))
assert out
match=re.search(r'var __agyTierId=\\(([$\\w]+)\\?[^;]+;',out)
assert match
print(json.dumps({'expression':match.group(0),'variable':match.group(1)}))`;
const patched=JSON.parse(execFileSync(process.env.PYTHON||'python',['-c',python],{cwd:root,encoding:'utf8',windowsHide:true}));
const badge=status=>vm.runInNewContext(patched.expression+'__agyPlanBadge',{[patched.variable]:status});
test('profile halo uses loaded planInfo when userTier is absent',()=>{
 for(const name of ['Pro','Google AI Pro','Ultra','Plus'])assert.equal(badge({planStatus:{planInfo:{planName:name}}}),name==='Google AI Pro'?'Pro':name);
});
test('profile halo respects explicit free tier ahead of a conflicting plan template',()=>{
 for(const tier of [{id:'free-tier'},{description:'Free'},{name:'Free'}])assert.equal(badge({userTier:tier,planStatus:{planInfo:{planName:'Pro'}}}),'');
});
test('profile halo accepts tier name and leaves absent/unknown data unbadged',()=>{
 assert.equal(badge({userTier:{name:'Ultra'}}),'Ultra');
 for(const value of [undefined,null,{}, {planStatus:{planInfo:{planName:'Free'}}}, {planStatus:{planInfo:{planName:'unknown'}}}])assert.equal(badge(value),'');
});

test('explicit tier takes precedence over a conflicting plan template',()=>{
 assert.equal(badge({userTier:{id:'pro'},planStatus:{planInfo:{planName:'Ultra'}}}),'Pro');
 assert.equal(badge({userTier:{id:'enterprise'},planStatus:{planInfo:{planName:'Pro'}}}),'');
});

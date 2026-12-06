import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const source=fs.readFileSync(process.env.DIFF_SOURCE||new URL('../src/patches/web_optimizations/workbench_diff_git.js',import.meta.url),'utf8');
function harness(){const pending=[],window={};const ctx={window,module:{exports:{}},setTimeout:()=>1,clearTimeout(){},console};vm.runInNewContext(source,ctx);const bridge=new Proxy({}, {get:(_,method)=>(token,id,...args)=>pending.push({method,id,args})});return{ctrl:ctx.module.exports.createDiffGitController(),bridge,pending,async reply(method,path,value){const i=pending.findIndex(x=>x.method===method&&x.args[0]===path);assert.ok(i>=0,'missing '+method+' '+path);const [q]=pending.splice(i,1);window.__agyEnvCb(q.id,JSON.stringify(value));await Promise.resolve();await Promise.resolve();}};}
test('slow earlier file result cannot replace current selected file',async()=>{const h=harness();const a=h.ctrl.selectFileDiff('a.txt',{bridge:h.bridge});const b=h.ctrl.selectFileDiff('b.txt',{bridge:h.bridge});const [qa,qb]=h.pending; // both use empty workspace
h.pending.splice(0,2); // callbacks remain registered
// resolve through public dispatcher retained by bridge context
// use id-aware reply helper below
h.pending.push(qb);await h.reply('workbenchReadFileAsync','',{ok:true,content:'B'});await b;
h.pending.push(qa);await h.reply('workbenchReadFileAsync','',{ok:true,content:'A'});await a;
assert.equal(h.ctrl.getState().selectedPath,'b.txt');assert.equal(h.ctrl.getState().activeDiff.path,'b.txt');assert.equal(h.ctrl.getState().activeDiff.content,'B');});
test('old workspace probe stops after superseding switch',async()=>{const h=harness();const a=h.ctrl.probeWorkspace('/a',{bridge:h.bridge});const b=h.ctrl.probeWorkspace('/b',{bridge:h.bridge});await h.reply('workbenchProbeAsync','/b',{gitAvailable:false});await h.reply('workbenchListFilesAsync','/b',{ok:true,entries:[{path:'b.txt'}]});await b;await h.reply('workbenchProbeAsync','/a',{gitAvailable:false});await Promise.resolve();assert.equal(h.pending.some(x=>x.args[0]==='/a'),false);await a;assert.equal(h.ctrl.getState().workspacePath,'/b');assert.equal(h.ctrl.getState().files[0].path,'b.txt');});
test('empty workspace clears previous files, diff and revert state',async()=>{const h=harness();const p=h.ctrl.probeWorkspace('/a',{bridge:h.bridge});await h.reply('workbenchProbeAsync','/a',{gitAvailable:false});await h.reply('workbenchListFilesAsync','/a',{ok:true,entries:[{path:'a.txt'}]});await p;await h.ctrl.selectFileDiff({path:'a.txt',patchText:'old patch'});await h.ctrl.previewRevert(['.']);await h.ctrl.probeWorkspace('',{bridge:h.bridge});const s=h.ctrl.getState();assert.equal(s.files.length,0);assert.equal(s.activeDiff,null);assert.equal(s.revertPreview,null);assert.equal(s.selectedPath,'');});
test('dismissed revert preview stays dismissed after delayed response',async()=>{const h=harness();const p=h.ctrl.previewRevert(['a.txt'],{bridge:h.bridge});h.ctrl.clearRevertPreview();await h.reply('workbenchPreviewRevertAsync','',{ok:true,targetFiles:['a.txt']});await p;assert.equal(h.ctrl.getState().revertPreview,null);});
test('failed native read remains an error rather than empty file',async()=>{const h=harness();const p=h.ctrl.selectFileDiff('a.txt',{bridge:h.bridge});await h.reply('workbenchReadFileAsync','',{ok:false,error:'Permission denied'});await p;assert.equal(h.ctrl.getState().activeDiff.error,'Permission denied');});

for (const boundary of ['workbenchListFilesAsync','workbenchGitStatusAsync','workbenchGitLogAsync']) {
  test('superseded workspace cannot commit at '+boundary, async()=>{
    const h=harness();
    const start=h.ctrl.probeWorkspace('/old',{bridge:h.bridge});
    await h.reply('workbenchProbeAsync','/old',{ok:true,gitAvailable:true,isGitRepo:true,branch:'old'});
    if(boundary!=='workbenchListFilesAsync')await h.reply('workbenchListFilesAsync','/old',{ok:true,entries:[{path:'old.txt'}]});
    if(boundary==='workbenchGitLogAsync')await h.reply('workbenchGitStatusAsync','/old',{ok:true,entries:[],branch:'old'});
    const current=h.ctrl.probeWorkspace('/new',{bridge:h.bridge});
    await h.reply('workbenchProbeAsync','/new',{ok:true,gitAvailable:false});
    await h.reply('workbenchListFilesAsync','/new',{ok:true,entries:[{path:'new.txt'}]});await current;
    const before=JSON.stringify(h.ctrl.getState());
    await h.reply(boundary,'/old',{ok:true,entries:[{path:'wrong.txt'}],commits:[{hash:'old'}],branch:'old'});await start;
    assert.equal(JSON.stringify(h.ctrl.getState()),before);
    assert.equal(h.pending.length,0);
  });
}

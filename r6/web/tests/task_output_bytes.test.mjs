import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(process.env.TASK_SOURCE||new URL('../src/patches/web_optimizations/task_store.js',import.meta.url),'utf8');
async function output(text,limit){const ctx={window:{},module:{exports:{}},console};vm.runInNewContext(source,ctx);const store=ctx.module.exports.createTaskStore();store.ingest({type:'agent_state_update',cascadeId:'local',payload:{status:'COMPLETED',steps:[{sourceTrajectoryStepInfo:{stepIndex:0},type:21,status:3,runCommand:{output:text}}]}});return store.expandStep('local',0,{maxDetailBytes:limit});}
test('Chinese output obeys actual UTF8 byte budget',async()=>{const s=await output('中文字',7);assert.equal(s.detailText,'中文');assert.equal(Buffer.byteLength(s.detailText),6);assert.equal(s.detailTruncated,true);});
test('emoji truncation never splits a surrogate pair',async()=>{const s=await output('🙂🙂',5);assert.equal(s.detailText,'🙂');assert.equal(s.detailTruncated,true);});
test('default 64KiB is bytes rather than UTF16 units',async()=>{const s=await output('中'.repeat(40000),undefined);assert.ok(Buffer.byteLength(s.detailText)<=65536);assert.equal(s.detailTruncated,true);});
test('invalid byte budgets use bounded default',async()=>{for(const n of [NaN,Infinity,-1]){const s=await output('a'.repeat(70000),n);assert.equal(s.detailText.length,65536);assert.equal(s.detailTruncated,true);}});
test('zero limit is empty and marked truncated while exact ASCII is preserved',async()=>{const z=await output('a',0);assert.equal(z.detailText,'');assert.equal(z.detailTruncated,true);const a=await output('abc',3);assert.equal(a.detailText,'abc');assert.equal(a.detailTruncated,false);});

test('all small UTF8 budgets keep complete Unicode codepoints',async()=>{const text='a中🙂éZ';for(let limit=0;limit<=12;limit++){const s=await output(text,limit);let expected='';for(const c of text){if(Buffer.byteLength(expected+c)>limit)break;expected+=c;}assert.equal(s.detailText,expected);assert.equal(s.detailBytes,Buffer.byteLength(expected));assert.equal(s.detailTruncated,expected!==text);}});

test('rendered output marks truncation without marking complete output',async()=>{
 const ctx={window:{},module:{exports:{}},console};vm.runInNewContext(source,ctx);const api=ctx.module.exports;
 for(const [text,limit,truncated] of [['abcdef',3,true],['abc',3,false]]){
  const store=api.createTaskStore();store.ingest({type:'agent_state_update',cascadeId:'fixture',payload:{status:'COMPLETED',steps:[{sourceTrajectoryStepInfo:{stepIndex:0},type:21,status:3,runCommand:{output:text}}]}});await store.expandStep('fixture',0,{maxDetailBytes:limit});
  const E={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity).filter(x=>x!=null&&x!==false)})};
  const tree=api.renderTasksTab({E,ui:{DetailSection:'section',CardContainer:'article',StatusBadge:'badge'},taskStore:store,cascadeId:'fixture'});
  const all=[];function walk(n){if(!n||typeof n!=='object')return;if(n.props?.['data-testid']==='agy-wb-step-truncated-0')all.push(n);for(const c of n.children||[])walk(c);}walk(tree);
  assert.equal(all.length,truncated?1:0);if(truncated){assert.match(JSON.stringify(all),/truncated|截斷/i);assert.match(JSON.stringify(tree),/abc/);}
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(process.env.TASK_SOURCE||new URL('../src/patches/web_optimizations/task_store.js',import.meta.url),'utf8');
function fixture(count,supported=true){
 const context={window:{CSS:supported===null?undefined:{supports:typeof supported==='function'?supported:()=>supported},ResizeObserver:class{observe(){} disconnect(){}}},module:{exports:{}},console};vm.runInNewContext(source,context);const api=context.module.exports,store=api.createTaskStore();
 store.ingest({type:'agent_state_update',cascadeId:'synthetic',payload:{status:'COMPLETED',steps:Array.from({length:count},(_,i)=>({sourceTrajectoryStepInfo:{stepIndex:i},type:21,status:3,runCommand:{commandLine:'local '+i,output:'detail '+i}}))}});
 const E={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity).filter(v=>v!=null&&v!==false)})};
 const ui={DetailSection:'section',CardContainer:'article',StatusBadge:'badge',SettingsRow:'row',ActionButton:'button'};
 const render=()=>api.renderTasksTab({E,ui,taskStore:store,cascadeId:'synthetic'});
 const all=tree=>{const found=[];function walk(n){if(!n||typeof n!=='object')return;found.push(n);for(const child of n.children||[])walk(child);}walk(tree);return found;};
 return {store,render,all,context};
}
test('long collapsed lists keep every unique row, accessible toggle and lazy detail',()=>{
 for(const count of [100,101,1000]){
  const f=fixture(count),nodes=f.all(f.render()),rows=nodes.filter(n=>/^agy-wb-step-row-/.test(n.props['data-testid']||''));
  assert.equal(rows.length,count);assert.equal(new Set(rows.map(n=>n.props.key)).size,count);
  assert.equal(nodes.filter(n=>/^agy-wb-step-detail-/.test(n.props['data-testid']||'')).length,0);
  for(const row of rows){
   const button=row.children.find(n=>n.type==='button');assert.equal(button.props['aria-expanded'],false);assert.equal(typeof button.props.onClick,'function');assert.equal(button.props.style.minHeight,'44px');
   assert.equal(button.props.style.outlineOffset,'-2px','paint containment must keep focus outline inside row');
   assert.equal(row.props.style?.contentVisibility,count>100?'auto':undefined);
   if(count>100)assert.equal(row.props.style.containIntrinsicSize,'var(--agy-step-row-size, 44px)');
  }
  assert.ok(f.store.getTask('synthetic').steps.every(s=>!s.detailLoaded));
 }
});
test('last offscreen row expands and collapses without losing rows or clipping natural detail',async()=>{
 const f=fixture(1000);let nodes=f.all(f.render()),button=nodes.find(n=>n.props['data-testid']==='agy-wb-step-toggle-999');
 button.props.onClick();await new Promise(setImmediate);
 nodes=f.all(f.render());const row=nodes.find(n=>n.props['data-testid']==='agy-wb-step-row-999');
 assert.equal(nodes.filter(n=>/^agy-wb-step-row-/.test(n.props['data-testid']||'')).length,1000);
 assert.equal(row.props.style,undefined,'expanded detail retains natural size');
 const detail=nodes.find(n=>n.props['data-testid']==='agy-wb-step-detail-999');assert.ok(detail);assert.equal(detail.children[0],'$ local 999\ndetail 999');
 button=nodes.find(n=>n.props['data-testid']==='agy-wb-step-toggle-999');assert.equal(button.props['aria-expanded'],true);button.props.onClick();
 nodes=f.all(f.render());assert.equal(nodes.find(n=>n.props['data-testid']==='agy-wb-step-row-999').props.style?.contentVisibility,'auto');assert.ok(!nodes.some(n=>n.props['data-testid']==='agy-wb-step-detail-999'));
});

test('WebViews missing either containment capability keep all rows fully rendered',()=>{
 for(const supported of [false,null,(property)=>property==='content-visibility',(property)=>property==='contain-intrinsic-size']){
  const f=fixture(1000,supported),nodes=f.all(f.render()),rows=nodes.filter(n=>/^agy-wb-step-row-/.test(n.props['data-testid']||''));
  assert.equal(rows.length,1000);assert.ok(rows.every(row=>row.props.style===undefined));
  const last=nodes.find(n=>n.props['data-testid']==='agy-wb-step-toggle-999');assert.equal(typeof last.props.onClick,'function');assert.equal(last.props['aria-expanded'],false);
 }
});

test('one measured row follows text zoom and observer cleanup rejects queued stale updates',()=>{
 const f=fixture(1000);let observer,height=45.3333,writes=0,disconnected=0;const values=new Map();
 const button={get offsetHeight(){return Math.floor(height)},getBoundingClientRect(){return{height}}};
 const node={querySelector:()=>button,style:{getPropertyValue:k=>values.get(k)||'',setProperty:(k,v)=>{values.set(k,v);writes++;}}};
 f.context.window.ResizeObserver=class{constructor(callback){this.callback=callback;observer=this;}observe(target){assert.equal(target,button)}disconnect(){disconnected++;}};
 const tree=f.render();assert.equal(typeof tree.props.ref,'function');tree.props.ref(node);
 assert.equal(values.get('--agy-step-row-size'),'47px');assert.equal(writes,1);
 observer.callback();assert.equal(writes,1,'unchanged sizes do not trigger layout writes');
 height=53.3333;observer.callback();assert.equal(values.get('--agy-step-row-size'),'55px');
 tree.props.ref(null);assert.equal(disconnected,1);height=80;observer.callback();assert.equal(writes,2,'detached observer callback cannot change old root');
});
test('without ResizeObserver, long lists stay fully rendered for reliable font changes',()=>{
 const f=fixture(1000);f.context.window.ResizeObserver=undefined;const tree=f.render();
 assert.equal(tree.props.ref,undefined);assert.ok(f.all(tree).filter(n=>/^agy-wb-step-row-/.test(n.props['data-testid']||'')).every(row=>row.props.style===undefined));
});

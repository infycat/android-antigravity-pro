import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function reactHarness(){
 let cursor=0;const slots=[],effects=[],cleanups=[];
 const E={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity).filter(x=>x!==false&&x!=null)}),Fragment:p=>p.children,
 useState(init){const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return [slots[i],v=>slots[i]=typeof v==='function'?v(slots[i]):v]},
 useRef(init){const i=cursor++;return slots[i]||(slots[i]={current:init})},useCallback:f=>f,useMemo:f=>f(),useId:()=>String(cursor++),
 useEffect(fn){const i=cursor++;if(!(i in slots)){slots[i]=true;effects.push(fn)}}};
 function resolve(n){if(Array.isArray(n))return n.map(resolve);if(!n||typeof n!=='object')return n;if(typeof n.type==='function')return resolve(n.type({...n.props,children:n.children}));return {...n,children:n.children.map(resolve)}}
 return {E,render(fn){cursor=0;const tree=resolve(fn());while(effects.length){const c=effects.shift()();if(typeof c==='function')cleanups.push(c)}return tree},cleanup(){cleanups.forEach(f=>f())}};
}
function all(n,pred){if(!n||typeof n!=='object')return [];if(Array.isArray(n))return n.flatMap(x=>all(x,pred));return [...(pred(n)?[n]:[]),...(n.children||[]).flatMap(x=>all(x,pred))]}
function text(n){if(typeof n==='string'||typeof n==='number')return String(n);return (Array.isArray(n)?n:n?.children||[]).map(text).join(' ')}

test('each account retains 32px quota rings with -- for missing data and 0% only for confirmed zero',async()=>{
 const accounts=[{id:'missing',email:'missing@example.test',name:'Missing',tier:'Pro'},{id:'zero',email:'zero@example.test',name:'Zero',tier:'Pro',quota:{gemini5h:0,geminiWeekly:0,claude5h:0,claudeWeekly:0}},{id:'partial',email:'partial@example.test',name:'Partial',tier:'Pro',quota:{gemini5h:50}}];
 const calls=[],refreshPayloads=[];const w={__AG_NATIVE_BRIDGE_TOKEN__:'fixture',__agI18n:{getLang:()=> 'en',t:en=>en},addEventListener(){},removeEventListener(){},Android:{}};
 const reply=req=>queueMicrotask(()=>w.__agyEnvCb(req,JSON.stringify({ok:true,accounts,activeAccountId:'missing'})));
 w.Android.listAccountsAsync=(token,req)=>{calls.push('list');reply(req)};
 w.Android.syncCurrentAccountAsync=(token,payload,req)=>{calls.push('sync');reply(req)};
 w.Android.refreshAllAccountsAsync=(token,payload,req)=>{calls.push('refreshAll');refreshPayloads.push(JSON.parse(payload));reply(req)};
 const context=vm.createContext({window:w,document:{documentElement:{classList:{contains:()=>false},style:{}},body:{classList:{contains:()=>false}}},navigator:{},localStorage:{getItem:()=>null,setItem(){}},setTimeout,clearTimeout,queueMicrotask,console});
 vm.runInContext(fs.readFileSync(new URL('../src/patches/web_optimizations/account_switcher.js',import.meta.url),'utf8'),context);
 const r=reactHarness();const render=()=>r.render(()=>w.__agyAccountSwitcher.renderAccountManager({E:r.E,gz:{createPortal:e=>e}}));
 try{
  render();await new Promise(resolve=>setTimeout(resolve,20));const tree=render();const rows=all(tree,n=>n.props['data-testid']==='agy-account-card');assert.equal(rows.length,3);
  for(const row of rows){const cards=all(row,n=>n.props['data-testid']==='agy-account-quota-ring');assert.equal(cards.length,2,'missing quota must not remove account rings');for(const card of cards){const svg=all(card,n=>n.type==='svg')[0];assert.equal(svg.props.width,32);assert.equal(svg.props.height,32);assert.equal(card.props.style.width,'100%');assert.equal(card.props.style.height,'40px');assert.equal(card.props.style.minWidth,0)}}
  assert.match(text(rows[0]),/5h -- · W --/);assert.doesNotMatch(text(rows[0]),/0%|100%/);
  assert.match(text(rows[1]),/5h 0% · W 0%/);assert.match(text(rows[2]),/5h 50% · W --/);
  assert.equal(calls.filter(c=>c==='refreshAll').length,1,'opening the account list starts one background all-account refresh');
  assert.equal(refreshPayloads[0].force,false,'background refresh respects cooldown');
  const refreshButton=all(tree,n=>n.props['data-testid']==='agy-refresh-all-accounts')[0];assert.ok(refreshButton,'manual all-account refresh action is present');
  refreshButton.props.onClick();await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(calls.filter(c=>c==='refreshAll').length,2,'manual action refreshes the complete saved-account list');
  assert.equal(refreshPayloads[1].force,true,'manual refresh explicitly bypasses cooldown');
  assert.ok(!calls.includes('switch'),'refreshing the list never switches accounts');
  assert.ok(calls.every(c=>c==='list'||c==='sync'||c==='refreshAll'));
 }finally{r.cleanup()}
});

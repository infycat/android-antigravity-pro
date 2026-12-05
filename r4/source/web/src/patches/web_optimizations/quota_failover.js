/** Quota-only handoff: native error classification + native retry(type7), never replay a prompt. */
(function(root){
 'use strict';
 function family(label){return /^(gemini|neon|carbon|argon|hydrogen)\b/i.test(label||'')?'gemini':/^(claude|gpt|codex|openai|sonnet|opus)\b/i.test(label||'')?'claude':null;}
 function score(account,families,now){
  if(!account||account.isActive||account.isExpired||!Number.isFinite(account.expiryMs)||account.expiryMs<now+900000)return 0;
  var q=account.quota;if(!q||!Number.isFinite(q.updatedAt)||q.updatedAt>now||now-q.updatedAt>900000)return 0;
  var values=[];for(var f of families){var a=q[f==='gemini'?'gemini5h':'claude5h'],b=q[f==='gemini'?'geminiWeekly':'claudeWeekly'];if(!Number.isFinite(a)||!Number.isFinite(b)||a<=0||b<=0||a>100||b>100)return 0;values.push(a,b);}return values.length?Math.min.apply(Math,values):0;
 }
 function choose(accounts,families,tried,now){return accounts.filter(a=>tried.indexOf(a.id)<0&&score(a,families,now)>0).sort((a,b)=>score(b,families,now)-score(a,families,now)||String(a.id).localeCompare(String(b.id)))[0]||null;}
 function create(env){
  var state={ready:false,enabled:false,pending:{},message:'idle'},listeners=new Set(),binding=null,busy=false,epoch=0;
  function emit(message){if(message)state.message=message;listeners.forEach(f=>f());}
  function accept(res){if(!res||!res.ok)throw Error('NATIVE_HANDOFF_FAILED');state={...state,...res,ready:true};emit();return res;}
  async function command(data){var ticket=epoch,res=await env.call('quotaFailover',data);return ticket===epoch?accept(res):res;}
  function current(b,v){return binding===b&&epoch===v&&state.enabled;}
  function activeElsewhere(){return (env.tasks()||[]).some(t=>['RUNNING','BUSY','CANCELING'].includes(t.runStatus)||t.cancelState==='requested');}
  async function tick(){
   var b=binding,v=epoch;if(busy||!state.ready||!state.enabled||!b||b.kind!=='longTermQuotaExceeded'||!Number.isInteger(b.step)||b.step<0||!b.cascadeId||!b.modelId||!b.families.length||b.modelSupported===false||activeElsewhere())return;
   busy=true;
   try{
    await command({action:'get'});if(!current(b,v))return;
    var p=state.pending||{};
    if(p.cascadeId===b.cascadeId&&p.step===b.step){
     if(p.status!=='switching')return;
     if(p.target!==state.activeAccountId){if(p.source!==state.activeAccountId)emit('account_changed');return;}
     if(p.modelId!==b.modelId||p.families!==b.families.join(',')||!b.modelAvailable||!b.quotaPositive){emit('model_unavailable');await command({action:'stop'});return;}
     // Native claim is persisted before retry. A crash or uncertain reply cannot double-submit.
     await command({action:'claim',cascadeId:b.cascadeId,modelId:b.modelId,step:b.step});
     if(!current(b,v)){emit('selection_changed');return;}
     emit('resuming');await b.retry();emit('resumed');return;
    }
    var tried=p.cascadeId===b.cascadeId?(p.tried||[]):[];
    if(tried.length>=3){emit('exhausted');return;}
    var target=choose(state.accounts||[],b.families,tried.concat([state.activeAccountId]),env.now());
    if(!target){emit('no_candidate');return;}
    if(!current(b,v))return;
    await command({action:'prepare',source:state.activeAccountId,target:target.id,cascadeId:b.cascadeId,modelId:b.modelId,families:b.families.join(','),step:b.step});
    if(!current(b,v)){await command({action:'stop'});return;}
    emit('switching');
    var switched=await env.call('switchAccount',{id:target.id,automatic:true,nonce:state.pending.nonce});
    if(!switched||!switched.ok){emit('switch_blocked');await command({action:'stop'});return;}
    // The core restart reloads the WebView; the new native binding claims the durable handoff.
    if(switched.reloaded!==true){emit('reload_required');await command({action:'stop'});}
   }catch(_){emit('stopped');}finally{busy=false;}
  }
  async function init(){try{await command({action:'get'});}catch(_){emit('unavailable');}}
  function observe(b){binding=b;epoch++;tick();return function(){if(binding===b){binding=null;epoch++;}};}
  async function setEnabled(value){epoch++;try{await command({action:'set',enabled:value===true});emit('idle');if(value)tick();return true;}catch(_){emit('stopped');return false;}}
  return {init,tick,observe,setEnabled,getState:()=>state,subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);}};
 }
 if(typeof module==='object')module.exports={family,score,choose,create};
 if(!root.document)return;
 var api=create({call:(method,payload)=>root.__agyAccountSwitcher.callNative(method,payload),tasks:()=>root.__agyTaskStore?.listTasks?.()||[],now:()=>Date.now()});
 var zh={idle:'啟用後，僅在伺服器確認額度不足時切換；同一任務最多使用 3 個帳戶。',switching:'額度不足，正在切換可用帳戶…',resuming:'正在接續原任務…',resumed:'已提交原生續跑。',no_candidate:'沒有可確認同模型額度的帳戶；已停止自動切換。',exhausted:'已達本次帳戶嘗試上限。',model_unavailable:'新帳戶未提供原模型，已停止續跑。',account_changed:'帳戶已由其他操作變更，已停止續跑。',selection_changed:'目前對話或設定已變更，已停止續跑。',switch_blocked:'切換未完成，或仍有終端／背景工作；已停止。',reload_required:'核心尚未完成重新載入，已停止。',stopped:'自動續跑已停止，請檢查目前任務。',unavailable:'原生切換服務尚未就緒。'};
 function renderSetting(E){
  function Setting(){var pair=E.useState(0);E.useEffect(()=>api.subscribe(()=>pair[1](x=>x+1)),[]);var s=api.getState();return E.createElement('div',{'data-testid':'agy-quota-failover-setting',className:'agy-card rounded-2xl border border-border px-3 py-2 flex items-center justify-between gap-3'},E.createElement('div',{className:'min-w-0'},E.createElement('div',{className:'text-sm font-medium'},'額度不足自動切換帳戶並續跑'),E.createElement('div',{role:'status','aria-live':'polite',className:'text-xs text-muted-foreground mt-1'},zh[s.message]||zh.idle)),E.createElement('button',{type:'button',role:'switch','aria-label':'額度不足自動切換帳戶並續跑','aria-checked':s.enabled,disabled:!s.ready,'data-testid':'agy-quota-failover-toggle',onClick:()=>api.setEnabled(!s.enabled),className:'shrink-0 rounded-full bg-secondary border border-border',style:{width:44,minWidth:44,height:26,padding:3,background:s.enabled?'var(--primary)':'var(--secondary)' }},E.createElement('span',{style:{display:'block',width:20,height:20,borderRadius:'50%',background:'var(--foreground)',transform:s.enabled?'translateX(17px)':'translateX(0)'}})));}
  return E.createElement(Setting);
 }
 var CachedSetting=null;
 root.__agyQuotaFailover={...api,renderSetting:E=>{if(!CachedSetting){const container=renderSetting(E);CachedSetting=container.type;}return E.createElement(CachedSetting);}};
 api.init();
 root.setInterval(()=>api.tick(),1000);
})(typeof window==='object'?window:globalThis);

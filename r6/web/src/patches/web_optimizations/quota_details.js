function __agyInitQuotaDetails(){
  var root=typeof window==='object'?window:globalThis;
  'use strict';
  function extract(bucket){
    bucket=bucket||{};
    var raw=bucket.remaining&&bucket.remaining.case==='remainingFraction'?bucket.remaining.value:null;
    var fraction=raw!==null&&raw!==undefined&&Number.isFinite(Number(raw))&&Number(raw)>=0&&Number(raw)<=1?Number(raw):null;
    var seconds=bucket.resetTime&&bucket.resetTime.seconds;
    var millis=seconds!==undefined&&seconds!==null?Number(seconds)*1000+Number(bucket.resetTime.nanos||0)/1e6:NaN;
    var date=Number.isFinite(millis)?new Date(millis):null;
    return {fraction:fraction,remainingPercent:fraction===null?null:fraction*100,usedPercent:fraction===null?null:(1-fraction)*100,resetTime:date&&!isNaN(date.getTime())?date.toISOString():null,absoluteProvided:false};
  }
  function formatPercent(value,locale){return value===null?'—':new Intl.NumberFormat(locale||'en',{maximumFractionDigits:8}).format(value)+'%';}
  function render(opts){
    if(!opts||!opts.E)return null;
    var E=opts.E,info=extract(opts.bucket);if(info.fraction===null&&!info.resetTime)return null;
    var lang='en';try{lang=root.__agI18n.getLang()}catch(_){}var zh=/^zh/.test(lang),t=function(en,cn){return zh?cn:en};
    var row=function(label,value){return E.createElement('div',{className:'flex items-start justify-between gap-3 min-w-0'},E.createElement('span',{className:'text-foreground'},label),E.createElement('span',{className:'text-foreground tabular-nums text-right break-words min-w-0'},value));};
    var reset=info.resetTime?new Intl.DateTimeFormat(lang,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(info.resetTime)):null;
    return E.createElement('details',{'data-testid':'agy-quota-numeric-details','data-bucket-id':opts.bucket.bucketId||'',className:opts.compact?'min-w-0':'mx-3 mb-2 min-w-0'},
      E.createElement('summary',{className:'text-xs text-foreground hover:text-foreground cursor-pointer select-none py-1',style:{minHeight:'28px',lineHeight:'20px'}},t('Percentage & reset details','比例與重置詳情')),
      E.createElement('div',{className:'rounded-lg border border-border bg-secondary/20 p-2 text-xs space-y-1.5 min-w-0'},
        row(t('Remaining (precise)','精確剩餘比例'),formatPercent(info.remainingPercent,lang)),
        row(t('Used (precise)','精確已用比例'),formatPercent(info.usedPercent,lang)),
        reset&&row(t('Resets at (local time)','重置時間（本地）'),reset),
        E.createElement('p',{className:'m-0 text-foreground leading-relaxed break-words'},t('The service provides only the remaining percentage, without an absolute allowance or a comparable free-plan baseline. Token counts, request counts and plan multipliers are not available.','服務僅提供剩餘比例，沒有絕對總額或可比較的免費方案基準，因此無法得出 token、次數或方案倍數。'))));
  }
  var api={extract:extract,formatPercent:formatPercent,render:render};root.__agyQuotaDetails=api;if(typeof module==='object'&&module.exports)module.exports=api;
}
__agyInitQuotaDetails();


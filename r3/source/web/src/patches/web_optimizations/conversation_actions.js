/* Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution. */
/** Touch long-press reveals the existing React row actions; no duplicate mutations. */
(function(){
var timer=0,held=null,startX=0,startY=0,suppressClick=false;
function clear(){clearTimeout(timer);timer=0;}
function hide(){document.querySelectorAll('[data-agy-held]').forEach(function(r){r.removeAttribute('data-agy-held');});held=null;}
var style=document.createElement('style');style.textContent='[data-agy-held] .agy-row-actions{display:flex!important;opacity:1!important;pointer-events:auto!important}[data-agy-held] .agy-row-status{opacity:0!important}[data-agy-held] .agy-row-actions button{min-width:40px;min-height:40px}[data-agy-held]{min-height:48px}';document.head.appendChild(style);
document.addEventListener('pointerdown',function(e){if(e.pointerType==='mouse'||e.button!==0)return;var row=e.target.closest('[data-testid="conversation-row-sidebar"]');if(!row||e.target.closest('button,input'))return;clear();startX=e.clientX;startY=e.clientY;timer=setTimeout(function(){hide();held=row;row.setAttribute('data-agy-held','true');suppressClick=true;},550);},true);
document.addEventListener('pointermove',function(e){if(Math.abs(e.clientX-startX)>10||Math.abs(e.clientY-startY)>10)clear();},true);
document.addEventListener('pointerup',clear,true);document.addEventListener('pointercancel',clear,true);
document.addEventListener('contextmenu',function(e){if(held&&held.contains(e.target)){e.preventDefault();e.stopPropagation();}},true);
document.addEventListener('click',function(e){if(suppressClick){suppressClick=false;if(!e.target.closest('button')){e.preventDefault();e.stopPropagation();return;}}if(held&&!held.contains(e.target))hide();},true);
document.addEventListener('keydown',function(e){if(e.key==='Escape')hide();});
})();

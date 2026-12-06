import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/patches/web_optimizations/net_quota_healer.js', import.meta.url), 'utf8');
const start = source.indexOf('    function mountBlockingPage(card) {');
const end = source.indexOf('\n    function renderFallbackUI(', start);
assert.ok(start >= 0 && end > start);

class Node {
  constructor(tag = 'DIV') { this.parentNode = this.parentElement = null; this.tagName = tag; this.children = []; this.attrs = new Map(); this.style = {position:'',isolation:''}; }
  appendChild(n) { n.remove(); this.children.push(n); n.parentNode = this; n.parentElement = this; return n; }
  remove() { if (this.parentNode) this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = this.parentElement = null; }
  contains(n) { return n === this || this.children.some(c => c.contains(n)); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  setAttribute(k,v) { this.attrs.set(k,String(v)); }
  removeAttribute(k) { this.attrs.delete(k); }
  hasAttribute(k) { return this.attrs.has(k); }
}
function fixture(withHost = true) {
  const body = new Node('BODY'), head = new Node('HEAD'), sidebar = body.appendChild(new Node('ASIDE'));
  const settings = sidebar.appendChild(new Node('BUTTON')), modal = body.appendChild(new Node());
  const modalButton = modal.appendChild(new Node('BUTTON'));
  let pane = withHost ? body.appendChild(new Node('MAIN')) : null;
  const background = pane?.appendChild(new Node());
  background?.setAttribute('aria-hidden', 'false');
  const card = new Node('SECTION'), retry = card.appendChild(new Node('BUTTON'));
  const listeners = new Map(), classes = new Set(); let sync, disconnected = false;
  const context = vm.createContext({Map,Array,getComputedStyle:()=>({position:'static'}),
    document:{body,head,documentElement:{classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)}},
      createElement:tag=>new Node(tag.toUpperCase()), querySelector:()=>pane,
      addEventListener:(n,f)=>listeners.set(n,f),removeEventListener:n=>listeners.delete(n)},
    blockingEvents:['click','keydown','wheel','focusin'],activeNavigationGuard:null,
    MutationObserver:class { constructor(f){sync=f;} observe(){} disconnect(){disconnected=true;} }
  });
  vm.runInContext(source.slice(start,end)+'\nthis.mount = mountBlockingPage;',context);
  const release = context.mount(card);
  const event = (target,type='click',key='')=>{const e={target,type,key,cancelable:true,prevented:false,stopped:false,preventDefault(){this.prevented=true},stopImmediatePropagation(){this.stopped=true}};listeners.get(type)?.(e);return e;};
  return {body,head,sidebar,settings,modalButton,background,card,retry,context,release,event,classes,
    get pane(){return pane},setPane(p){pane?.remove();pane=body.appendChild(p);sync()},
    get disconnected(){return disconnected},listeners};
}

test('right error pane leaves sidebar and settings portals interactive, blocks only right background',()=>{
  const f=fixture();
  assert.equal(f.card.parentNode,f.pane);assert.equal(f.pane.style.isolation,'isolate');assert.equal(f.sidebar.hasAttribute('inert'),false);
  assert.equal(f.background.hasAttribute('inert'),true);
  for(const target of [f.settings,f.modalButton])for(const type of ['click','keydown','wheel','focusin']){
    const e=f.event(target,type,'Tab');assert.equal(e.prevented,false);assert.equal(e.stopped,false);
  }
  assert.equal(f.event(f.background).prevented,true);
  const tab=f.event(f.retry,'keydown','Tab');assert.equal(tab.prevented,false);assert.equal(tab.stopped,true);
  f.release();assert.equal(f.background.hasAttribute('inert'),false);assert.equal(f.background.getAttribute('aria-hidden'),'false');
  assert.equal(f.pane.style.position,'');assert.equal(f.pane.style.isolation,'');assert.equal(f.listeners.size,0);assert.equal(f.disconnected,true);
});

test('missing right pane never falls back to a whole-body overlay; later pane mounts correctly',()=>{
  const f=fixture(false);assert.equal(f.card.parentNode,null);assert.equal(f.event(f.settings).prevented,false);
  const pane=new Node('MAIN'),child=pane.appendChild(new Node());f.setPane(pane);
  assert.equal(f.card.parentNode,pane);assert.equal(child.hasAttribute('inert'),true);assert.equal(f.sidebar.hasAttribute('inert'),false);f.release();
});

test('React main replacement restores old attributes and protects only the replacement content',()=>{
  const f=fixture(),old=f.pane,pane=new Node('MAIN'),child=pane.appendChild(new Node());
  f.setPane(pane);assert.equal(f.background.hasAttribute('inert'),false);assert.equal(old.style.position,'');
  assert.equal(f.card.parentNode,pane);assert.equal(child.hasAttribute('inert'),true);
  assert.equal(f.event(f.settings).stopped,false);f.release();assert.equal(child.hasAttribute('inert'),false);
});

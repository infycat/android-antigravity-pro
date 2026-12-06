import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ACCOUNT_SWITCHER_PATH = new URL('../src/patches/web_optimizations/account_switcher.js', import.meta.url);
const ACCOUNT_SWITCHER_CODE = fs.readFileSync(ACCOUNT_SWITCHER_PATH, 'utf8');

function createStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    dump() { return Object.fromEntries(map.entries()); }
  };
}

function createWindowEvents() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = listeners.get(ev.type);
      if (!set) return true;
      for (const fn of [...set]) fn(ev);
      return true;
    }
  };
}

function reactHarness() {
  let cursor = 0;
  const slots = [];
  const effects = [];
  const cleanups = [];
  const E = {
    createElement(type, props, ...children) {
      return {
        type,
        props: props || {},
        children: children.flat(Infinity).filter((x) => x !== false && x != null)
      };
    },
    Fragment: (p) => p.children,
    useState(init) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init;
      return [slots[i], (v) => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }];
    },
    useRef(init) {
      const i = cursor++;
      return slots[i] || (slots[i] = { current: init });
    },
    useCallback: (f) => f,
    useMemo: (f) => f(),
    useId: () => String(cursor++),
    useEffect(fn) {
      const i = cursor++;
      if (!(i in slots)) {
        slots[i] = true;
        effects.push(fn);
      }
    }
  };
  function resolve(n) {
    if (Array.isArray(n)) return n.map(resolve);
    if (!n || typeof n !== 'object') return n;
    if (typeof n.type === 'function') return resolve(n.type({ ...n.props, children: n.children }));
    return { ...n, children: n.children.map(resolve) };
  }
  return {
    E,
    render(fn) {
      cursor = 0;
      const tree = resolve(fn());
      while (effects.length) {
        const c = effects.shift()();
        if (typeof c === 'function') cleanups.push(c);
      }
      return tree;
    },
    cleanup() {
      while (cleanups.length) {
        const fn = cleanups.pop();
        if (typeof fn === 'function') fn();
      }
    }
  };
}

function findAll(n, pred) {
  if (!n || typeof n !== 'object') return [];
  if (Array.isArray(n)) return n.flatMap((x) => findAll(x, pred));
  return [...(pred(n) ? [n] : []), ...(n.children || []).flatMap((x) => findAll(x, pred))];
}

function createSwitcherEnv({ android = {}, storage = createStorage() } = {}) {
  const events = createWindowEvents();
  const dispatchedEvents = [];
  class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }
  const w = {
    __AG_NATIVE_BRIDGE_TOKEN__: 'tok-test',
    __agI18n: { getLang: () => 'en', t: (en) => en },
    localStorage: storage,
    CustomEvent: MockCustomEvent,
    addEventListener: events.addEventListener,
    removeEventListener: events.removeEventListener,
    dispatchEvent(ev) {
      dispatchedEvents.push(ev);
      return events.dispatchEvent(ev);
    },
    Android: android
  };
  const doc = {
    documentElement: { classList: { contains: () => false }, style: {} },
    body: { classList: { contains: () => false } }
  };
  const ctx = vm.createContext({
    window: w,
    document: doc,
    navigator: {},
    localStorage: storage,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    console
  });
  vm.runInContext(ACCOUNT_SWITCHER_CODE, ctx);
  return { w, storage, dispatchedEvents };
}

test('cacheAccountAvatar & seedAvatarCacheFromAccounts validate https://, normalize email, and expose __agyGetVaultAvatar', () => {
  const { w, storage, dispatchedEvents } = createSwitcherEnv();
  const api = w.__agyAccountSwitcher;

  assert.equal(api.cacheAccountAvatar('  Alice@Example.COM ', 'https://lh3.googleusercontent.com/a/alice=s96-c'), true);
  assert.equal(storage.getItem('agy_avatar_v1:alice@example.com'), 'https://lh3.googleusercontent.com/a/alice=s96-c');
  assert.equal(w.__agyGetVaultAvatar('ALICE@example.com'), 'https://lh3.googleusercontent.com/a/alice=s96-c');

  // Reject unsafe or empty URLs and missing emails
  assert.equal(api.cacheAccountAvatar('bob@example.com', 'http://insecure.example/a.png'), false);
  assert.equal(api.cacheAccountAvatar('bob@example.com', 'javascript:alert(1)'), false);
  assert.equal(api.cacheAccountAvatar('bob@example.com', 'data:image/png;base64,AAAA'), false);
  assert.equal(api.cacheAccountAvatar('bob@example.com', 'https://bad url with space'), false);
  assert.equal(api.cacheAccountAvatar('bob@example.com', ''), false);
  assert.equal(api.cacheAccountAvatar('   ', 'https://lh3.googleusercontent.com/a/x'), false);
  assert.equal(storage.getItem('agy_avatar_v1:bob@example.com'), null);
  assert.equal(w.__agyGetVaultAvatar('bob@example.com'), '');

  const seeded = api.seedAvatarCacheFromAccounts([
    { email: 'CaroL@Example.com', picture: 'https://lh3.googleusercontent.com/a/carol' },
    { email: 'bad@example.com', picture: 'http://example.com/bad.jpg' },
    null,
    { email: 'dave@example.com', picture: 'https://lh3.googleusercontent.com/a/dave' }
  ]);
  assert.equal(seeded, 2);
  assert.equal(storage.getItem('agy_avatar_v1:carol@example.com'), 'https://lh3.googleusercontent.com/a/carol');
  assert.equal(storage.getItem('agy_avatar_v1:dave@example.com'), 'https://lh3.googleusercontent.com/a/dave');

  const avatarEvents = dispatchedEvents.filter((e) => e.type === 'agy:avatar-cache-updated');
  assert.equal(avatarEvents.length, 2);
  assert.deepEqual([...avatarEvents[1].detail.emails], ['carol@example.com', 'dave@example.com']);

  // Fallback to in-memory vault cache even when localStorage throws
  const brokenEnv = createSwitcherEnv({
    storage: {
      getItem() { throw new Error('QuotaExceeded'); },
      setItem() { throw new Error('QuotaExceeded'); }
    }
  });
  assert.equal(brokenEnv.w.__agyAccountSwitcher.cacheAccountAvatar('Mem@Example.com', 'https://lh3.googleusercontent.com/a/mem'), true);
  assert.equal(brokenEnv.w.__agyGetVaultAvatar('mem@example.com'), 'https://lh3.googleusercontent.com/a/mem');
});

test('boot seeding works synchronously via Android.listAccounts() and asynchronously via listAccountsAsync', async () => {
  // 1. Synchronous boot seeding before W3b runs
  const syncEnv = createSwitcherEnv({
    android: {
      listAccounts() {
        return JSON.stringify({
          ok: true,
          accounts: [
            { email: 'SyncUser@Example.com', picture: 'https://lh3.googleusercontent.com/a/sync-user' }
          ]
        });
      }
    }
  });
  assert.equal(
    syncEnv.storage.getItem('agy_avatar_v1:syncuser@example.com'),
    'https://lh3.googleusercontent.com/a/sync-user'
  );
  assert.equal(
    syncEnv.w.__agyGetVaultAvatar('syncuser@example.com'),
    'https://lh3.googleusercontent.com/a/sync-user'
  );

  // 2. Async boot seeding via callNative('listAccounts')
  const asyncEnv = createSwitcherEnv({
    android: {
      listAccountsAsync(tk, reqId) {
        queueMicrotask(() => asyncEnv.w.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          accounts: [
            { email: 'AsyncUser@Example.com', picture: 'https://lh3.googleusercontent.com/a/async-user' }
          ]
        })));
      }
    }
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(
    asyncEnv.storage.getItem('agy_avatar_v1:asyncuser@example.com'),
    'https://lh3.googleusercontent.com/a/async-user'
  );
});

test('importRefreshTokens, switchAccount, OAuth callback, and refreshAllAccounts all seed agy_avatar_v1:<email>', async () => {
  const storage = createStorage();
  const android = {
    listAccountsAsync(tk, reqId) {
      queueMicrotask(() => env.w.__agyEnvCb(reqId, JSON.stringify({
        ok: true,
        activeAccountId: 'a1',
        accounts: [{ id: 'a1', email: 'active@example.com', name: 'Active', tier: 'Free' }]
      })));
    },
    syncCurrentAccountAsync(tk, payload, reqId) {
      queueMicrotask(() => env.w.__agyEnvCb(reqId, JSON.stringify({
        ok: true,
        accounts: [{ id: 'a1', email: 'active@example.com', name: 'Active', tier: 'Free' }]
      })));
    },
    importRefreshTokensAsync(tk, payload, reqId) {
      queueMicrotask(() => env.w.__agyEnvCb(reqId, JSON.stringify({
        ok: true,
        imported: 1,
        failed: [],
        switched: true,
        accounts: [
          { id: 'a1', email: 'active@example.com', name: 'Active', tier: 'Free' },
          { id: 'a2', email: 'Imported@Example.com', name: 'Imported', picture: 'https://lh3.googleusercontent.com/a/imported', tier: 'Pro' }
        ]
      })));
    },
    switchAccountAsync(tk, payload, reqId) {
      queueMicrotask(() => env.w.__agyEnvCb(reqId, JSON.stringify({
        ok: true,
        account: { id: 'a3', email: 'Switched@Example.com', picture: 'https://lh3.googleusercontent.com/a/switched' },
        accounts: [
          { id: 'a3', email: 'Switched@Example.com', name: 'Switched', picture: 'https://lh3.googleusercontent.com/a/switched', tier: 'Ultra', isActive: true }
        ]
      })));
    },
    refreshAllAccountsAsync(tk, payload, reqId) {
      queueMicrotask(() => env.w.__agyEnvCb(reqId, JSON.stringify({
        ok: true,
        refreshedCount: 2,
        quotaUpdatedCount: 1,
        failedCount: 0,
        accounts: [
          { id: 'a3', email: 'Switched@Example.com', name: 'Switched', picture: 'https://lh3.googleusercontent.com/a/switched', tier: 'Ultra', isActive: true },
          { id: 'a4', email: 'Refreshed@Example.com', name: 'Refreshed', picture: 'https://lh3.googleusercontent.com/a/refreshed', tier: 'Plus' }
        ]
      })));
    }
  };

  const env = createSwitcherEnv({ android, storage });
  const r = reactHarness();
  const render = () => r.render(() => env.w.__agyAccountSwitcher.renderAccountManager({
    E: r.E,
    gz: { createPortal: (el) => el }
  }));

  try {
    render();
    await new Promise((res) => setTimeout(res, 25));
    let tree = render();

    // Refresh Token import seeds cache
    findAll(tree, (n) => n.props['data-testid'] === 'agy-add-account-btn')[0].props.onClick();
    tree = render();
    findAll(tree, (n) => n.props['data-testid'] === 'agy-add-tab-token')[0].props.onClick();
    tree = render();
    findAll(tree, (n) => n.props['data-testid'] === 'agy-import-tokens-input')[0].props.onChange({ target: { value: '1//0gTESTTOKEN1234567890' } });
    tree = render();
    findAll(tree, (n) => n.props['data-testid'] === 'agy-import-tokens-btn')[0].props.onClick();
    await new Promise((res) => setTimeout(res, 25));
    assert.equal(storage.getItem('agy_avatar_v1:imported@example.com'), 'https://lh3.googleusercontent.com/a/imported');

    // OAuth push callback seeds cache
    env.w.__agyOnAccountOAuthResult(JSON.stringify({
      ok: true,
      switched: true,
      account: { id: 'a5', email: 'OAuth@Example.com', picture: 'https://lh3.googleusercontent.com/a/oauth' },
      accounts: [
        { id: 'a5', email: 'OAuth@Example.com', name: 'OAuth', picture: 'https://lh3.googleusercontent.com/a/oauth', tier: 'Pro', isActive: true },
        { id: 'a3', email: 'Switched@Example.com', name: 'Switched', tier: 'Ultra' }
      ]
    }));
    assert.equal(storage.getItem('agy_avatar_v1:oauth@example.com'), 'https://lh3.googleusercontent.com/a/oauth');

    // Switch account seeds cache
    tree = render();
    const switchBtn = findAll(tree, (n) => n.props['data-testid'] === 'agy-switch-account-btn')[0];
    assert.ok(switchBtn);
    switchBtn.props.onClick?.();
    if (switchBtn.props.onKeyDown) switchBtn.props.onKeyDown({ key: 'Enter', preventDefault() {} });
    await new Promise((res) => setTimeout(res, 25));
    assert.equal(storage.getItem('agy_avatar_v1:switched@example.com'), 'https://lh3.googleusercontent.com/a/switched');

    // Manual refreshAllAccounts seeds cache
    tree = render();
    findAll(tree, (n) => n.props['data-testid'] === 'agy-refresh-all-accounts')[0].props.onClick();
    await new Promise((res) => setTimeout(res, 25));
    assert.equal(storage.getItem('agy_avatar_v1:refreshed@example.com'), 'https://lh3.googleusercontent.com/a/refreshed');
  } finally {
    r.cleanup();
  }
});

test('account_switcher renders .agy-avatar-sub-ring halo and .agy-liquid-pro-badge for Pro/Ultra/Plus and omits halo for Free or empty tier', async () => {
  const accounts = [
    { id: 'pro', email: 'pro@example.com', name: 'Pro User', tier: 'Google AI Pro', picture: 'https://lh3.googleusercontent.com/a/pro' },
    { id: 'ultra', email: 'ultra@example.com', name: 'Ultra User', tier: 'g1-ultra-tier', picture: 'https://lh3.googleusercontent.com/a/ultra' },
    { id: 'plus', email: 'plus@example.com', name: 'Plus User', tier: 'Plus', picture: 'https://lh3.googleusercontent.com/a/plus' },
    { id: 'free', email: 'free@example.com', name: 'Free User', tier: 'Free', picture: 'https://lh3.googleusercontent.com/a/free' },
    { id: 'empty', email: 'empty@example.com', name: 'Empty User', tier: '' },
    { id: 'ent', email: 'ent@example.com', name: 'Ent User', tier: 'Enterprise' }
  ];
  const storage = createStorage();
  const android = {
    listAccountsAsync(tk, reqId) {
      queueMicrotask(() => env.w.__agyEnvCb(reqId, JSON.stringify({ ok: true, accounts, activeAccountId: 'pro' })));
    },
    syncCurrentAccountAsync(tk, payload, reqId) {
      queueMicrotask(() => env.w.__agyEnvCb(reqId, JSON.stringify({ ok: true, accounts })));
    },
    refreshAllAccountsAsync(tk, payload, reqId) {
      queueMicrotask(() => env.w.__agyEnvCb(reqId, JSON.stringify({ ok: true, accounts })));
    }
  };

  const env = createSwitcherEnv({ android, storage });
  const r = reactHarness();
  const render = () => r.render(() => env.w.__agyAccountSwitcher.renderAccountManager({
    E: r.E,
    gz: { createPortal: (el) => el }
  }));

  try {
    render();
    await new Promise((res) => setTimeout(res, 25));
    const tree = render();
    const cards = findAll(tree, (n) => n.props['data-testid'] === 'agy-account-card');
    assert.equal(cards.length, 6);

    const byKey = new Map(cards.map((c) => {
      const imgs = findAll(c, (n) => n.type === 'img');
      const hasHalo = findAll(c, (n) => String(n.props.className || '').split(/\s+/).includes('agy-avatar-sub-ring')).length > 0;
      const badges = findAll(c, (n) => String(n.props.className || '').split(/\s+/).includes('agy-liquid-pro-badge'));
      const textContent = findAll(c, () => true).flatMap((n) => n.children || []).filter((x) => typeof x === 'string').join(' ');
      return [textContent, { hasHalo, badges: badges.map((b) => b.children.join('')), imgs }];
    }));

    const findCard = (name) => [...byKey.entries()].find(([txt]) => txt.includes(name))[1];

    assert.equal(findCard('Pro User').hasHalo, true);
    assert.deepEqual(findCard('Pro User').badges, ['Pro']);
    assert.equal(findCard('Pro User').imgs[0].props.referrerPolicy, 'no-referrer');

    assert.equal(findCard('Ultra User').hasHalo, true);
    assert.deepEqual(findCard('Ultra User').badges, ['Ultra']);

    assert.equal(findCard('Plus User').hasHalo, true);
    assert.deepEqual(findCard('Plus User').badges, ['Plus']);

    assert.equal(findCard('Free User').hasHalo, false);
    assert.deepEqual(findCard('Free User').badges, []);

    assert.equal(findCard('Empty User').hasHalo, false);
    assert.deepEqual(findCard('Empty User').badges, []);

    assert.equal(findCard('Ent User').hasHalo, false);
    assert.deepEqual(findCard('Ent User').badges, []);
  } finally {
    r.cleanup();
  }
});

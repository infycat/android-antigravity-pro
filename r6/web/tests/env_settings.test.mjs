import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '../..');
const ENV_SETTINGS_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/env_settings.js');
const SETTINGS_UI_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/settings_ui.js');
const BRIDGE_CORE_FILES = [
  'web/src/core/namespace.js',
  'web/src/core/polyfills-process.js',
  'web/src/core/config.js',
  'web/src/core/csrf.js',
  'web/src/core/endpoints.js',
  'web/src/core/fetch-rewrite.js',
  'web/src/core/public-api.js'
];

const envSettings = require(ENV_SETTINGS_PATH);
const settingsUI = require(SETTINGS_UI_PATH);

function createMockReact() {
  let stateSlots = [];
  let cursor = 0;
  let idSeq = 0;

  function createElement(type, props, ...children) {
    const flat = children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true);
    return { type, props: props || {}, children: flat };
  }

  function renderTree(fn, props) {
    cursor = 0;
    return resolveNode(fn(props));
  }

  function resolveNode(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(resolveNode);
    if (typeof node.type === 'function') {
      const next = node.type({ ...(node.props || {}), children: node.children });
      return resolveNode(next);
    }
    return {
      ...node,
      children: (node.children || []).map(resolveNode)
    };
  }

  function findAll(node, pred, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
      node.forEach((n) => findAll(n, pred, out));
      return out;
    }
    if (pred(node)) out.push(node);
    (node.children || []).forEach((c) => findAll(c, pred, out));
    return out;
  }

  return {
    E: {
      createElement,
      Fragment: (p) => p.children,
      useState(init) {
        const idx = cursor++;
        if (!(idx in stateSlots)) {
          stateSlots[idx] = typeof init === 'function' ? init() : init;
        }
        const set = (v) => {
          stateSlots[idx] = typeof v === 'function' ? v(stateSlots[idx]) : v;
        };
        return [stateSlots[idx], set];
      },
      useEffect() {},
      useCallback(fn) { return fn; },
      useRef(init) { return { current: init }; },
      useId() { return 'env-mock-id-' + (++idSeq); }
    },
    renderTree,
    findAll,
    reset() { stateSlots = []; cursor = 0; }
  };
}

function withLang(lang, fn) {
  const prevWindow = globalThis.window;
  const prevUI = globalThis.__agySettingsUI;
  globalThis.__agySettingsUI = settingsUI;
  globalThis.window = {
    __agySettingsUI: settingsUI,
    __agI18n: {
      getLang: () => lang,
      t: (en, zhHant) => (lang === 'en' ? en : zhHant)
    }
  };
  try {
    return fn();
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevUI === undefined) delete globalThis.__agySettingsUI;
    else globalThis.__agySettingsUI = prevUI;
  }
}

test('mapRootStatus covers all 6 RootStatusPolicy states in EN and zh-Hant without collapsing adb_only/detected/pending', () => {
  const cases = [
    {
      raw: { rootStatus: 'authorized', appRootAuthorized: true, deviceRootDetected: true },
      en: 'App Root Authorized',
      zh: '已取得 Root 授權',
      tone: 'green',
      appAuth: true,
      devDet: true
    },
    {
      raw: { rootStatus: 'adb_only', appRootAuthorized: false, deviceRootDetected: true },
      en: 'Root Enabled (ADB Only)',
      zh: 'Root 已開啟（僅 ADB）',
      tone: 'orange',
      appAuth: false,
      devDet: true
    },
    {
      raw: { rootStatus: 'detected', appRootAuthorized: false, deviceRootDetected: true },
      en: 'Device Root Open (App Unauthorized)',
      zh: 'Root 已開啟，應用未授權',
      tone: 'orange',
      appAuth: false,
      devDet: true
    },
    {
      raw: { rootStatus: 'pending', appRootAuthorized: false, deviceRootDetected: false },
      en: 'Root Check Pending / Timed Out',
      zh: '授權等待／逾時',
      tone: 'orange',
      appAuth: false,
      devDet: false
    },
    {
      raw: { rootStatus: 'denied', appRootAuthorized: false, deviceRootDetected: false },
      en: 'su Detected (Denied)',
      zh: '偵測到 su（未授權）',
      tone: 'orange',
      appAuth: false,
      devDet: false
    },
    {
      raw: { rootStatus: 'unavailable', appRootAuthorized: false, deviceRootDetected: false },
      en: 'Unavailable',
      zh: '未偵測到可用 Root',
      tone: 'neutral',
      appAuth: false,
      devDet: false
    }
  ];

  for (const c of cases) {
    withLang('en', () => {
      const m = envSettings.mapRootStatus(c.raw);
      assert.equal(m.status, c.raw.rootStatus);
      assert.equal(m.label, c.en);
      assert.equal(m.tone, c.tone);
      assert.equal(m.appRootAuthorized, c.appAuth);
      assert.equal(m.deviceRootDetected, c.devDet);
    });
    withLang('zh-Hant', () => {
      const m = envSettings.mapRootStatus(c.raw);
      assert.equal(m.label, c.zh);
      assert.equal(m.tone, c.tone);
      assert.equal(m.appRootAuthorized, c.appAuth);
      assert.equal(m.deviceRootDetected, c.devDet);
    });
  }

  // adb_only must NEVER report appRootAuthorized: true even if caller passes noisy flag
  withLang('zh-Hant', () => {
    const adbForced = envSettings.mapRootStatus({ rootStatus: 'adb_only', appRootAuthorized: true, deviceRootDetected: true });
    assert.equal(adbForced.appRootAuthorized, false);
    assert.equal(adbForced.deviceRootDetected, true);
    assert.equal(adbForced.label, 'Root 已開啟（僅 ADB）');
  });
});

test('mapInstallState handles all 5 environmentInstall states, empty {}, and contradictory ready payloads truthfully', () => {
  withLang('zh-Hant', () => {
    const sBoot = envSettings.mapInstallState({
      environmentArchitecture: 'x86_64',
      environmentInstall: { status: 'installing-bootstrap', message: '正在安裝原生 x86_64 環境', pendingPackages: [] }
    });
    assert.equal(sBoot.tone, 'orange');
    assert.equal(sBoot.isReady, false);
    assert.equal(sBoot.label, '正在安裝基礎環境');

    const sPkgs = envSettings.mapInstallState({
      environmentArchitecture: 'x86_64',
      environmentInstall: { status: 'installing-packages', message: '正在自動下載必要開發套件', pendingPackages: ['git', 'gradle'] }
    });
    assert.equal(sPkgs.tone, 'orange');
    assert.equal(sPkgs.isReady, false);
    assert.deepEqual(sPkgs.pendingPackages, ['git', 'gradle']);

    const sRetry = envSettings.mapInstallState({
      environmentArchitecture: 'x86_64',
      prefixInstalled: true,
      pkgOk: true,
      environmentInstall: { status: 'pending-retry', message: '部分套件等待網路或下次重試；已完成項目保留', pendingPackages: ['gradle', 'clang'] }
    });
    assert.equal(sRetry.tone, 'orange');
    assert.equal(sRetry.isReady, false);
    assert.equal(sRetry.label, '等待網路／重試中');
    assert.deepEqual(sRetry.pendingPackages, ['gradle', 'clang']);

    const sFailed = envSettings.mapInstallState({
      environmentArchitecture: 'x86_64',
      environmentInstall: { status: 'failed', message: 'pkg selftest failed after repair', pendingPackages: [] }
    });
    assert.equal(sFailed.tone, 'red');
    assert.equal(sFailed.isReady, false);
    assert.equal(sFailed.showErrorBanner, true);
    assert.equal(sFailed.label, '安裝失敗');

    const sReady = envSettings.mapInstallState({
      environmentArchitecture: 'x86_64',
      prefixInstalled: true,
      pkgOk: true,
      environmentInstall: { status: 'ready', message: '環境與必要套件已就緒', pendingPackages: [] }
    });
    assert.equal(sReady.tone, 'green');
    assert.equal(sReady.isReady, true);
    assert.equal(sReady.label, '已就緒');

    // Contradictory ready states MUST NOT render green
    const sBadPkg = envSettings.mapInstallState({
      prefixInstalled: true,
      pkgOk: false,
      environmentInstall: { status: 'ready', pendingPackages: [] }
    });
    assert.equal(sBadPkg.tone, 'orange');
    assert.equal(sBadPkg.isReady, false);

    const sBadPrefix = envSettings.mapInstallState({
      prefixInstalled: false,
      pkgOk: true,
      environmentInstall: { status: 'ready', pendingPackages: [] }
    });
    assert.equal(sBadPrefix.tone, 'orange');
    assert.equal(sBadPrefix.isReady, false);

    const sBadPending = envSettings.mapInstallState({
      prefixInstalled: true,
      pkgOk: true,
      environmentInstall: { status: 'ready', pendingPackages: ['gradle'] }
    });
    assert.equal(sBadPending.tone, 'orange');
    assert.equal(sBadPending.isReady, false);

    const sEmpty = envSettings.mapInstallState({
      environmentArchitecture: 'x86_64',
      environmentInstall: {}
    });
    assert.equal(sEmpty.tone, 'orange');
    assert.equal(sEmpty.isReady, false);
  });
});

test('env_settings.render displays adb_only separation, architecture/assetRoot, pending-retry/failed banners, and tools', () => {
  withLang('zh-Hant', () => {
    const mock = createMockReact();
    const statusPayload = {
      shizukuStatus: 'not_running',
      shizukuDetail: 'Shizuku 未運行',
      rootStatus: 'adb_only',
      rootDetail: '模擬器 Root 已開啟，ADB Root 通道可用；應用程式未取得 su 通道',
      appRootAuthorized: false,
      deviceRootDetected: true,
      environmentArchitecture: 'x86_64',
      environmentAssetRoot: 'env/x86_64',
      prefix: '/data/user/0/com.agy/files/usr',
      prefixInstalled: true,
      pkgOk: true,
      pkgDetail: 'selftest ok',
      environmentInstall: {
        status: 'pending-retry',
        message: '鏡像下載逾時；已完成項目保留',
        architecture: 'x86_64',
        pendingPackages: ['gradle', 'aapt2']
      },
      tools: [
        { name: 'git', pkg: 'git', installed: true, version: 'git version 2.56.1' },
        { name: 'node', pkg: 'nodejs-lts', installed: true, version: 'exit 1' },
        { name: 'gradle', pkg: 'gradle', installed: false, version: '' }
      ]
    };

    const tree = mock.renderTree(() => envSettings.render({
      E: mock.E,
      initialStatus: statusPayload,
      skipAutoRefresh: true,
      callNativeAsync: async () => statusPayload
    }));

    const rootBadge = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-env-root-badge')[0];
    assert.equal(rootBadge.props['data-tone'], 'orange');
    assert.equal(rootBadge.children[0], 'Root 已開啟（僅 ADB）');

    const appRootBadge = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-env-app-root-badge')[0];
    assert.equal(appRootBadge.props['data-tone'], 'neutral');
    assert.equal(appRootBadge.children[0], '應用 Root：未授權');

    const devRootBadge = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-env-device-root-badge')[0];
    assert.equal(devRootBadge.props['data-tone'], 'orange');
    assert.equal(devRootBadge.children[0], '裝置 Root：已開啟');

    const archRow = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-env-arch-row')[0];
    assert.ok(JSON.stringify(archRow).includes('x86_64'));
    assert.ok(JSON.stringify(archRow).includes('env/x86_64'));

    const pendingBanner = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-env-pending-packages')[0];
    assert.ok(pendingBanner);
    assert.ok(String(pendingBanner.props.className).includes('agy-banner-warning'));
    assert.ok(JSON.stringify(pendingBanner).includes('gradle, aapt2'));
    assert.ok(JSON.stringify(pendingBanner).includes('已完成項目保留'));

    const gitStatus = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-env-tool-status-git')[0];
    assert.ok(String(gitStatus.props.className).includes('agy-badge-green'));
    assert.equal(gitStatus.children[0], 'git version 2.56.1');

    const nodeWarn = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-env-tool-status-node')[0];
    assert.equal(nodeWarn.props['data-tone'], 'orange');
    assert.equal(nodeWarn.children[0], 'exit 1');

    const gradleBtn = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-env-tool-install-gradle')[0];
    assert.ok(gradleBtn);
    assert.equal(gradleBtn.props.disabled, false);

    // Failed install state renders .agy-banner-error
    mock.reset();
    const failedPayload = {
      ...statusPayload,
      environmentArchitecture: 'aarch64',
      environmentAssetRoot: 'env',
      environmentInstall: { status: 'failed', message: 'Checksum mismatch on bootstrap', pendingPackages: ['git'] }
    };
    const failedTree = mock.renderTree(() => envSettings.render({
      E: mock.E,
      initialStatus: failedPayload,
      skipAutoRefresh: true,
      callNativeAsync: async () => failedPayload
    }));
    const errBanner = mock.findAll(failedTree, (n) => n.props && n.props['data-testid'] === 'agy-env-install-error')[0];
    assert.ok(errBanner);
    assert.equal(errBanner.props.role, 'alert');
    assert.ok(String(errBanner.props.className).includes('agy-banner-error'));
    assert.ok(JSON.stringify(errBanner).includes('Checksum mismatch on bootstrap'));
  });
});

test('bridge.core fetch-rewrite opt-in local zero-gen guard blocks generation/title/summary/translation/wakeup locally while allowing metadata/OAuth/pkg', async () => {
  function runBridgeCoreInVm(opts) {
    const fetchCalls = [];
    const storageMap = new Map(Object.entries(opts.localStorage || {}));
    const win = {
      __AGY_ZERO_GEN_GUARD__: opts.flag,
      __APP_CONFIG__: { coreOrigin: 'https://127.0.0.1:45157', csrfToken: 'tok-123' },
      location: { origin: 'file://', protocol: 'file:', href: 'file:///android_asset/web/index.html' },
      localStorage: {
        getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
        setItem: (k, v) => storageMap.set(k, String(v))
      },
      Headers: class FakeHeaders {
        constructor(init = {}) { this.map = { ...init }; }
        has(k) { return Object.keys(this.map).some((x) => x.toLowerCase() === k.toLowerCase()); }
        set(k, v) { this.map[k] = String(v); }
        get(k) { const key = Object.keys(this.map).find((x) => x.toLowerCase() === k.toLowerCase()); return key ? this.map[key] : null; }
      },
      fetch: async (u, init) => {
        const url = typeof u === 'string' ? u : u.url;
        fetchCalls.push(url);
        return { ok: true, status: 200, url, init };
      },
      console: { log() {}, warn() {} },
      setTimeout,
      clearTimeout
    };
    win.window = win;
    win.self = win;
    const src = BRIDGE_CORE_FILES
      .map((rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8'))
      .join('\n');
    const wrapped = `(function(window){\n${src}\n})(window);`;
    vm.runInNewContext(wrapped, { window: win, URL, URLSearchParams, Promise, Error, DOMException, RegExp, Object, Array, String, Number, Date, Math, setTimeout, clearTimeout });
    return { win, fetchCalls };
  }

  // 1. Active via global.__AGY_ZERO_GEN_GUARD__ === true
  {
    const { win, fetchCalls } = runBridgeCoreInVm({ flag: true });
    const blockedUrls = [
      '/exa.language_server_pb.LanguageServerService/SendUserCascadeMessage',
      'https://127.0.0.1:45157/exa.language_server_pb.LanguageServerService/StartBattleMode',
      '/exa.language_server_pb.LanguageServerService/SendAgentMessage',
      '/exa.language_server_pb.LanguageServerService/StartCascade',
      '/exa.language_server_pb.LanguageServerService/GenerateEnvironmentName',
      '/exa.language_server_pb.LanguageServerService/ForkConversation',
      '/exa.language_server_pb.LanguageServerService/DetectBattleModeAutoTrigger',
      '/exa.language_server_pb.LanguageServerService/GenerateConversationTitle',
      '/exa.language_server_pb.LanguageServerService/SummarizeConversation',
      '/exa.language_server_pb.LanguageServerService/TranslateTitle',
      '/exa.language_server_pb.LanguageServerService/WakeupModel?x=1',
      '/exa.language_server_pb.LanguageServerService/WarmupPlanner'
    ];
    for (const u of blockedUrls) {
      await assert.rejects(() => win.fetch(u, { method: 'POST' }), /Generation blocked by local zero-gen guard/);
    }
    assert.equal(fetchCalls.length, 0, 'Zero origFetch calls allowed for blocked generation paths');
    assert.equal(win.__agyZeroGenBlocked.length, blockedUrls.length);

    // Allowed read-only metadata, OAuth, and pkg/bootstrap URLs
    const allowedUrls = [
      '/exa.language_server_pb.LanguageServerService/GetUserStatus',
      '/exa.language_server_pb.LanguageServerService/JetboxSubscribeToState',
      '/exa.language_server_pb.LanguageServerService/GetCascadeTrajectory',
      'https://oauth2.googleapis.com/token',
      'https://mirrors.bfsu.edu.cn/termux/termux-main/binary-x86_64/Packages.gz'
    ];
    for (const u of allowedUrls) {
      const res = await win.fetch(u, { method: 'POST' });
      assert.equal(res.ok, true);
    }
    assert.equal(fetchCalls.length, allowedUrls.length);
  }

  // 2. Active via localStorage.getItem('agy_zero_gen_guard') === '1'
  {
    const { win, fetchCalls } = runBridgeCoreInVm({ flag: false, localStorage: { agy_zero_gen_guard: '1' } });
    await assert.rejects(
      () => win.fetch({ url: 'https://127.0.0.1:45157/exa.language_server_pb.LanguageServerService/SendUserCascadeMessage', method: 'POST', headers: {} }),
      /Generation blocked by local zero-gen guard/
    );
    assert.equal(fetchCalls.length, 0);
    assert.equal(win.__agyZeroGenBlocked.length, 1);
  }

  // 3. Opt-in: normal mode is unaffected when neither flag is set
  {
    const { win, fetchCalls } = runBridgeCoreInVm({ flag: undefined });
    const res = await win.fetch('/exa.language_server_pb.LanguageServerService/SendUserCascadeMessage', { method: 'POST' });
    assert.equal(res.ok, true);
    assert.equal(fetchCalls.length, 1);
  }
});

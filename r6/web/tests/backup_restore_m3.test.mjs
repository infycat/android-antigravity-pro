import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SETTINGS_UI_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/settings_ui.js');
const ACCOUNT_SWITCHER_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/account_switcher.js');
const BACKUP_RESTORE_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/backup_restore.js');
const USAGE_REPO_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/usage_repository.js');
const SRC_MANIFEST_PATH = path.join(ROOT, 'web/src.manifest');
const PATCH_MAIN_PATH = path.join(ROOT, 'web/patch_main.py');

function createStatefulReact() {
  let states = [];
  let refs = [];
  let stateCursor = 0;
  let refCursor = 0;
  let idSeq = 0;
  const cleanups = [];

  function createElement(type, props, ...children) {
    const flat = children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true);
    return { type, props: props || {}, children: flat };
  }
  function resolveNode(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(resolveNode);
    if (typeof node.type === 'function') {
      return resolveNode(node.type({ ...(node.props || {}), children: node.children }));
    }
    return { ...node, children: (node.children || []).map(resolveNode) };
  }
  function findAll(node, pred, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) { node.forEach((n) => findAll(n, pred, out)); return out; }
    if (pred(node)) out.push(node);
    (node.children || []).forEach((c) => findAll(c, pred, out));
    return out;
  }

  return {
    E: {
      createElement,
      Fragment: (p) => p.children,
      useState(init) {
        const idx = stateCursor++;
        if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
        return [states[idx], (v) => { states[idx] = typeof v === 'function' ? v(states[idx]) : v; }];
      },
      useEffect(fn) {
        if (cleanups.length === 0) {
          const c = fn();
          if (typeof c === 'function') cleanups.push(c);
        }
      },
      useCallback(fn) { return fn; },
      useMemo(fn) { return fn(); },
      useRef(init) {
        const idx = refCursor++;
        if (!(idx in refs)) refs[idx] = { current: init };
        return refs[idx];
      },
      useId() { return 'm3-id-' + (++idSeq); }
    },
    render(fn) {
      stateCursor = 0;
      refCursor = 0;
      return resolveNode(fn());
    },
    findAll,
    cleanup() { cleanups.forEach((c) => c()); }
  };
}

test('account_switcher.js enforces >=8 char passphrase, blocks plaintext secret clipboard/preview, and supports encrypted import', async () => {
  const clipboardWrites = [];
  const bridgeCalls = [];
  let exportPayloadToReturn = JSON.stringify({
    format: 'agy-accounts-encrypted',
    schemaVersion: 1,
    kdf: 'PBKDF2WithHmacSHA256',
    iterations: 120000,
    salt: 'c2FsdA==',
    alg: 'AES-256-GCM',
    iv: 'aXZpdml2aXZpdml2',
    ciphertext: 'ZW5jcnlwdGVkLWNpcGhlcnRleHQ='
  });

  const windowObj = {
    __AG_NATIVE_BRIDGE_TOKEN__: 'tok-123',
    __agI18n: { getLang: () => 'en', t: (en) => en },
    addEventListener() {},
    removeEventListener() {},
    navigator: {
      clipboard: {
        writeText: async (txt) => { clipboardWrites.push(txt); }
      }
    },
    Android: {
      listAccountsAsync(tk, reqId) {
        bridgeCalls.push({ method: 'listAccountsAsync', tk });
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({ ok: true, accounts: [], activeAccountId: '' })));
      },
      syncCurrentAccountAsync(tk, payload, reqId) {
        bridgeCalls.push({ method: 'syncCurrentAccountAsync', tk });
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({ ok: true, accounts: [] })));
      },
      exportAccountsAsync(tk, payloadJson, reqId) {
        bridgeCalls.push({ method: 'exportAccountsAsync', tk, payload: JSON.parse(payloadJson) });
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({ ok: true, count: 2, json: exportPayloadToReturn })));
      },
      importRefreshTokensAsync(tk, payloadJson, reqId) {
        bridgeCalls.push({ method: 'importRefreshTokensAsync', tk, payload: JSON.parse(payloadJson) });
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({ ok: true, imported: 2, failed: [], accounts: [] })));
      }
    }
  };
  const docObj = {
    documentElement: { classList: { contains: () => false }, style: {} },
    body: { classList: { contains: () => false } }
  };
  const ctx = {
    window: windowObj,
    document: docObj,
    navigator: windowObj.navigator,
    localStorage: { getItem: () => null, setItem: () => {} },
    setTimeout, clearTimeout, queueMicrotask, console, Date, Math, JSON, Array, Object, String, Number, Boolean, Promise, RegExp
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(ACCOUNT_SWITCHER_PATH, 'utf8'), ctx);

  const react = createStatefulReact();
  const gz = { createPortal: (el) => el };
  const renderModal = () => react.render(() => windowObj.__agyAccountSwitcher.renderAccountManager({ E: react.E, gz }));

  // Open Manage Accounts -> Backup & Sync tab
  let tree = renderModal();
  const manageBtn = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-manage-accounts-btn')[0];
  assert.ok(manageBtn);
  manageBtn.props.onClick();

  tree = renderModal();
  assert.ok(react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-encryption-warning').length === 1);
  const exportBtnShort = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-export-btn')[0];
  assert.equal(exportBtnShort.props.disabled, true);

  // Short passphrase keeps export disabled and does not call native
  const passInput = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-passphrase-input')[0];
  passInput.props.onChange({ target: { value: 'short' } });
  tree = renderModal();
  assert.equal(react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-export-btn')[0].props.disabled, true);

  // Valid >=8 char passphrase enables export, passes { passphrase }, and does NOT auto-copy plaintext secrets
  passInput.props.onChange({ target: { value: 'correct-horse-battery' } });
  tree = renderModal();
  const exportBtn = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-export-btn')[0];
  assert.equal(exportBtn.props.disabled, false);
  exportBtn.props.onClick();
  await new Promise((r) => setTimeout(r, 20));

  const expCall = bridgeCalls.find((c) => c.method === 'exportAccountsAsync');
  assert.ok(expCall);
  assert.deepEqual(expCall.payload, { passphrase: 'correct-horse-battery' });
  assert.equal(clipboardWrites.length, 0);

  tree = renderModal();
  const preview = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-json-preview')[0];
  assert.ok(preview);
  assert.ok(String(preview.children[0]).includes('agy-accounts-encrypted'));
  assert.equal(/refresh_token|1\/\//.test(String(preview.children[0])), false);

  // Defensive check: if native ever returned plaintext refresh_token JSON, UI blocks preview & clipboard
  exportPayloadToReturn = JSON.stringify([{ email: 'a@b.com', refresh_token: '1//0gSECRETTOKEN1234567890' }]);
  react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-export-btn')[0].props.onClick();
  await new Promise((r) => setTimeout(r, 20));
  tree = renderModal();
  assert.equal(react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-json-preview').length, 0);
  assert.equal(clipboardWrites.length, 0);

  // Switch to Token / Import tab and test encrypted payload import with passphrase
  const tokenTab = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-add-tab-token')[0];
  assert.ok(tokenTab);
  tokenTab.props.onClick();
  tree = renderModal();

  const tokenBox = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-import-tokens-input')[0];
  const encPayload = JSON.stringify({ format: 'agy-accounts-encrypted', schemaVersion: 1, iv: 'abc', ciphertext: 'def' });
  tokenBox.props.onChange({ target: { value: encPayload } });
  tree = renderModal();

  const importPassInput = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-import-passphrase-input')[0];
  assert.ok(importPassInput);

  // Attempting import without passphrase does not call native
  react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-import-tokens-btn')[0].props.onClick();
  assert.equal(bridgeCalls.some((c) => c.method === 'importRefreshTokensAsync'), false);

  importPassInput.props.onChange({ target: { value: 'decrypt-pass-123' } });
  tree = renderModal();
  react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-import-tokens-btn')[0].props.onClick();
  await new Promise((r) => setTimeout(r, 20));

  const impCall = bridgeCalls.find((c) => c.method === 'importRefreshTokensAsync');
  assert.ok(impCall);
  assert.equal(impCall.payload.passphrase, 'decrypt-pass-123');
  assert.equal(impCall.payload.input, encPayload);
  react.cleanup();
});

test('backup_restore.js aligns with exact Java BackupManager/PromptManager contract shapes (backups, zipBase64, webSettings, webPrefs, unknownConditions, spaceCheck, reload)', async () => {
  const stored = {
    ag_ui_lang: 'en',
    ag_desktop_mode: 'false',
    agy_auto_compact: 'true',
    agy_session_csrf_token: 'secret-csrf-must-not-export',
    'agy_avatar_v1:user@example.com': 'avatar-data',
    'agy.usage.events.v1': JSON.stringify({
      version: 1,
      events: {
        'm1:0': { id: 'm1:0', at: Date.UTC(2026, 10, 20), model: 'Gemini 4 Neon', modelId: 'MODEL_PLACEHOLDER_M532', input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }
      }
    })
  };
  const localStorageMock = {
    getItem: (k) => (k in stored ? stored[k] : null),
    setItem: (k, v) => { stored[k] = String(v); }
  };

  const bridgeCalls = [];
  let preflightMode = 'blocked';
  let sqliteEvents = [
    {
      schemaVersion: 2,
      eventId: 'm2:0',
      timestamp: Date.UTC(2026, 10, 21),
      rawModelLabel: 'Gemini 4 Neon',
      rawModelId: 'MODEL_PLACEHOLDER_M532',
      familyId: 'gemini-4-neon',
      displayName: 'Gemini 4 Neon',
      inputTokens: 40,
      outputTokens: 10,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      accountScope: 'device_cross_account',
      accountId: null
    }
  ];
  const windowObj = {
    __AG_NATIVE_BRIDGE_TOKEN__: 'tok-backup',
    __agI18n: { getLang: () => stored.ag_ui_lang, setLang: (l) => { stored.ag_ui_lang = l; }, t: (en) => en },
    addEventListener() {},
    removeEventListener() {},
    Android: {
      listBackupFilesAsync(tk, reqId) {
        bridgeCalls.push({ method: 'listBackupFilesAsync' });
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          backupsDir: '/data/user/0/com.agy/files/backups',
          backups: [{ fileName: 'agy-backup-20261128.zip', bytes: 4096, modifiedAtMs: 1764300000000 }]
        })));
      },
      exportBackupAsync(tk, payloadJson, reqId) {
        bridgeCalls.push({ method: 'exportBackupAsync', payload: JSON.parse(payloadJson) });
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          format: 'agy-pro-backup',
          schemaVersion: 1,
          fileName: 'agy-backup-new.zip',
          sha256: 'deadbeef12345678',
          secretExcluded: true
        })));
      },
      preflightBackupImportAsync(tk, payloadJson, reqId) {
        bridgeCalls.push({ method: 'preflightBackupImportAsync', payload: JSON.parse(payloadJson) });
        if (preflightMode === 'blocked') {
          queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({
            ok: false,
            valid: false,
            canCommit: false,
            spaceCheck: { ok: false, availableBytes: 1024, requiredBytes: 16777216 },
            errorCode: 'ERR_LOW_SPACE',
            error: 'Insufficient storage space',
            accountsUntouched: true
          })));
          return;
        }
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          valid: true,
          canCommit: true,
          mode: 'merge',
          spaceCheck: { ok: true, availableBytes: 1073741824, requiredBytes: 16777216 },
          accountsUntouched: true,
          selectedCategories: ['prompts', 'settings', 'usage_index', 'projects'],
          categories: {
            prompts: {
              ok: true,
              valid: true,
              canCommit: true,
              summary: { total: 2, createCount: 1, collisionCount: 0, conflictCount: 0 },
              unknownConditions: [
                {
                  profileId: 'imp-p1',
                  profileName: 'Mystery Rule',
                  unknownModels: ['MODEL_MYSTERY_99'],
                  unknownFamilies: ['Mystery Family 99'],
                  needsManualReselection: true
                }
              ],
              conflicts: []
            },
            settings: { valid: true, incomingThemeMode: 1, webPrefKeys: 3 },
            usage_index: { ok: true, valid: true, incomingCount: 1, newCount: 1, overlapCount: 0 },
            projects: { valid: true, incomingCount: 1, newCount: 1, collisionCount: 0 }
          }
        })));
      },
      commitBackupImportAsync(tk, payloadJson, reqId) {
        bridgeCalls.push({ method: 'commitBackupImportAsync', payload: JSON.parse(payloadJson) });
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          committed: true,
          mode: 'merge',
          appliedCategories: ['prompts', 'settings', 'usage_index', 'projects'],
          accountsUntouched: true,
          preservedOriginal: false,
          webPrefs: { ag_ui_lang: 'zh-Hant', ag_desktop_mode: 'true', agy_session_csrf_token: 'ignored-if-present' }
        })));
      },
      getUsageIndexStateAsync(tk, reqId) {
        bridgeCalls.push({ method: 'getUsageIndexStateAsync' });
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          schemaVersion: 2,
          events: sqliteEvents,
          cursors: [],
          meta: { schemaVersion: '2', lastUpdatedAtMs: String(Date.now()) }
        })));
      },
      upsertUsageBatchAsync(tk, payloadJson, reqId) {
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({ ok: true, upserted: 0, deleted: 0, totalEvents: sqliteEvents.length, meta: {} })));
      }
    }
  };
  let reloadCalls = 0;
  windowObj.__agyUsageAnalytics = {
    getRepository() { return windowObj.__agyUsageRepository.createRepository(); },
    async reload() {
      reloadCalls += 1;
      const r = this.getRepository();
      return r.load();
    }
  };

  const ctx = {
    window: windowObj,
    document: { head: null },
    localStorage: localStorageMock,
    setTimeout, clearTimeout, queueMicrotask, console, Date, Math, JSON, Array, Object, String, Number, Boolean, Promise, Set, Map, RegExp, Uint8Array, btoa: (s) => Buffer.from(s, 'binary').toString('base64')
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(SETTINGS_UI_PATH, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(USAGE_REPO_PATH, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(BACKUP_RESTORE_PATH, 'utf8'), ctx);

  // Verify gatherClientState excludes secrets
  const clientState = await windowObj.__agyBackupRestore.gatherClientState({ localStorage: localStorageMock });
  assert.equal(clientState.webPrefs.ag_ui_lang, 'en');
  assert.equal('agy_session_csrf_token' in clientState.webPrefs, false);
  assert.equal('agy_avatar_v1:user@example.com' in clientState.webPrefs, false);

  const react = createStatefulReact();
  const renderPanel = () => react.render(() => windowObj.__agyBackupRestore.render({ E: react.E, defaultCollapsed: false }));

  let tree = renderPanel();
  await new Promise((r) => setTimeout(r, 15));
  tree = renderPanel();

  // Saved backups list populated from Java "backups" key (not "No saved backups found")
  const fileSelect = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-file-select')[0];
  assert.ok(fileSelect);
  assert.equal(fileSelect.props['data-value'], 'agy-backup-20261128.zip');

  // Badge confirms OAuth secrets excluded & Confirm Restore disabled prior to preflight
  assert.ok(react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-secrets-excluded-badge').length === 1);
  assert.equal(react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-commit-btn')[0].props.disabled, true);

  // Export selective backup sends webSettings (not webPrefs)
  await react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-export-btn')[0].props.onClick();
  const expCall = bridgeCalls.find((c) => c.method === 'exportBackupAsync');
  assert.ok(expCall);
  assert.deepEqual(expCall.payload.categories, ['prompts', 'settings', 'usage_index', 'projects']);
  assert.equal(expCall.payload.webSettings.ag_ui_lang, 'en');
  assert.equal('agy_session_csrf_token' in expCall.payload.webSettings, false);

  // Blocked preflight via Java spaceCheck.ok=false keeps Confirm Restore disabled and shows alert
  await react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-preflight-btn')[0].props.onClick();
  tree = renderPanel();
  assert.equal(react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-commit-btn')[0].props.disabled, true);
  assert.ok(react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-preflight-error').length === 1);

  // External .zip upload sends zipBase64 on preflight & commit, surfaces unknownConditions warning
  const fileInput = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-file-input')[0];
  assert.ok(fileInput);
  fileInput.props.onChange({
    target: {
      files: [{ name: 'external.zip', arrayBuffer: async () => new Uint8Array([80, 75, 3, 4]).buffer }]
    }
  });
  await new Promise((r) => setTimeout(r, 10));
  tree = renderPanel();

  preflightMode = 'valid';
  await react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-preflight-btn')[0].props.onClick();
  tree = renderPanel();
  const pfCall = bridgeCalls.filter((c) => c.method === 'preflightBackupImportAsync').pop();
  assert.equal(pfCall.payload.fileName, 'external.zip');
  assert.equal(pfCall.payload.zipBase64, 'UEsDBA==');

  const commitBtn = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-commit-btn')[0];
  assert.equal(commitBtn.props.disabled, false);
  const unkWarn = react.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-backup-unknown-families-warning')[0];
  assert.ok(unkWarn);
  const unkText = JSON.stringify(unkWarn);
  assert.ok(unkText.includes('Mystery Family 99') && unkText.includes('MODEL_MYSTERY_99'));

  // Commit restore sends zipBase64, applies Java res.webPrefs, and reloads usage_index from SQLite
  await commitBtn.props.onClick();
  const commitCall = bridgeCalls.find((c) => c.method === 'commitBackupImportAsync');
  assert.equal(commitCall.payload.zipBase64, 'UEsDBA==');
  assert.equal(stored.ag_ui_lang, 'zh-Hant');
  assert.equal(stored.ag_desktop_mode, 'true');
  assert.equal(stored.agy_session_csrf_token, 'secret-csrf-must-not-export');
  assert.equal(reloadCalls, 1);
  assert.equal(bridgeCalls.some((c) => c.method === 'getUsageIndexStateAsync'), true);

  // Also verify normalizePreflightResult spaceCheck parsing directly
  const normLow = windowObj.__agyBackupRestore.normalizePreflightResult({
    ok: true,
    valid: true,
    canCommit: true,
    spaceCheck: { ok: false, availableBytes: 512, requiredBytes: 2048 }
  });
  assert.equal(normLow.spaceOk, false);
  assert.equal(normLow.canCommit, false);
  assert.equal(normLow.availableBytes, 512);
  assert.equal(normLow.requiredBytes, 2048);

  react.cleanup();
});

test('manifest registration, patch_main mount, and WebView safety invariants hold for M3 files', () => {
  const manifest = fs.readFileSync(SRC_MANIFEST_PATH, 'utf8');
  assert.ok(manifest.includes('src/patches/web_optimizations/usage_repository.js'));
  assert.ok(manifest.includes('src/patches/web_optimizations/usage_export.js'));
  assert.ok(manifest.includes('src/patches/web_optimizations/backup_restore.js'));

  const py = fs.readFileSync(PATCH_MAIN_PATH, 'utf8');
  assert.ok(py.includes('_patch_backup_restore'));
  assert.ok(py.includes('window.__agyBackupRestore.render({E,YU,bV,$U,aV,dV,lJ,IV,JV,rx,__agyBadge,Select:IV})'));

  for (const file of [BACKUP_RESTORE_PATH, ACCOUNT_SWITCHER_PATH]) {
    const clean = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/backdrop-filter/i.test(clean), false, `${path.basename(file)} must not use backdrop-filter`);
    assert.equal(/\bblur\(/i.test(clean), false, `${path.basename(file)} must not use blur()`);
    assert.equal(clean.includes("h('select'"), false, `${path.basename(file)} must not use h('select')`);
    assert.equal(clean.includes("type: 'date'"), false, `${path.basename(file)} must not use type: 'date'`);
  }
});

test('restore failure copy distinguishes verified originals, retained recovery, and unknown state',()=>{
  const context=vm.createContext({window:{__agI18n:{t:en=>en,getLang:()=> 'en'}},module:{exports:{}},setTimeout,clearTimeout,console});
  vm.runInContext(fs.readFileSync(BACKUP_RESTORE_PATH,'utf8'),context);
  const format=context.module.exports.formatRestoreFailure;
  assert.match(format({preservedOriginal:true}),/original data was preserved/);
  const retained=format({preservedOriginal:false,rollbackRetained:true,error:'Storage failure'});
  assert.match(retained,/automatic rollback did not complete/);assert.match(retained,/Recovery data was retained/);
  assert.doesNotMatch(retained,/original data was preserved/);
  assert.match(format({preservedOriginal:false}),/not been fully verified/);
  assert.match(format(null),/not been fully verified/);
});

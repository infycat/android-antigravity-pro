/* Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '../..');
const MODEL_CATALOG_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/model_catalog.js');
const SETTINGS_UI_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/settings_ui.js');
const WORKSPACE_STORE_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/workspace_store.js');
const TASK_STORE_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/task_store.js');
const DIFF_GIT_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/workbench_diff_git.js');
const PRO_WORKBENCH_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/pro_workbench.js');
const SRC_MANIFEST_PATH = path.join(ROOT, 'web/src.manifest');
const PATCH_MAIN_PATH = path.join(ROOT, 'web/patch_main.py');
const GENERATED_MAIN_PATH = path.join(ROOT, 'web/generated/main.js');
const CONV_ACTIONS_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/conversation_actions.js');

const ModelCatalog = require(MODEL_CATALOG_PATH);
const SettingsUI = require(SETTINGS_UI_PATH);
const WorkspaceStore = require(WORKSPACE_STORE_PATH);
const TaskStore = require(TASK_STORE_PATH);
const DiffGit = require(DIFF_GIT_PATH);
const ProWorkbench = require(PRO_WORKBENCH_PATH);

function createMockReact() {
  let stateSlots = [];
  let cursor = 0;
  let idSeq = 0;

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
  function collectText(node, out = []) {
    if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out; }
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) { node.forEach((n) => collectText(n, out)); return out; }
    (node.children || []).forEach((c) => collectText(c, out));
    return out;
  }

  return {
    E: {
      createElement,
      Fragment: (p) => p.children,
      useState(init) {
        const idx = cursor++;
        if (!(idx in stateSlots)) stateSlots[idx] = typeof init === 'function' ? init() : init;
        return [stateSlots[idx], (v) => { stateSlots[idx] = typeof v === 'function' ? v(stateSlots[idx]) : v; }];
      },
      useEffect() {},
      useCallback(fn) { return fn; },
      useMemo(fn) { return fn(); },
      useRef(init) { return { current: init }; },
      useId() { return 'm4-id-' + (++idSeq); }
    },
    renderTree(fn, props) {
      cursor = 0;
      return resolveNode(fn(props));
    },
    findAll,
    collectText
  };
}

test('workspace_store.buildProjectGroups separates Pinned, Projects, Outside of Project, and Archived strictly', () => {
  const projects = [
    {
      project: {
        id: 'proj-alpha',
        name: 'Alpha App',
        archived: false,
        projectResources: { resources: [{ folderUri: 'file:///work/alpha' }] },
        environments: { environments: [{ id: 'env-local', displayName: 'Local Android' }] }
      }
    },
    {
      project: {
        id: 'proj-beta',
        name: 'Beta Lib',
        archived: false,
        projectResources: { resources: [{ gitFolder: { folderUri: 'file:///work/beta' } }] }
      }
    }
  ];

  const nativeWorkspaces = [
    {
      workspaceId: 'proj-alpha',
      projectId: 'proj-alpha',
      name: 'Alpha App',
      projectPath: '/work/alpha',
      pathValidation: { valid: true, status: 'ok', canonicalPath: '/work/alpha', readable: true, writable: true, isGitRepo: true },
      prefs: { modelPreference: 'MODEL_PLACEHOLDER_M532', lastCascadeId: 'c-1', lastOpenedAtMs: 5000 }
    },
    {
      workspaceId: 'proj-beta',
      projectId: 'proj-beta',
      name: 'Beta Lib',
      projectPath: '/work/beta',
      pathValidation: { valid: false, status: 'missing', canonicalPath: '/work/beta', readable: false, writable: false, isGitRepo: false },
      prefs: { modelPreference: 'MODEL_PLACEHOLDER_M427', lastOpenedAtMs: 2000 }
    }
  ];

  const summaries = {
    'c-1': {
      title: 'Fix Alpha Gradle',
      trajectoryMetadata: { projectId: 'proj-alpha', workspaceUris: ['file:///work/alpha'] },
      annotations: { pinned: true, archived: false },
      lastModifiedTime: 6000
    },
    'c-2': {
      title: 'Archived Alpha Task',
      trajectoryMetadata: { projectId: 'proj-alpha' },
      annotations: { pinned: true, archived: true },
      lastModifiedTime: 9000
    },
    'c-3': {
      title: 'Quick Question Outside',
      trajectoryMetadata: { projectId: 'outside-of-project' },
      annotations: { archived: false },
      lastModifiedTime: 4000
    }
  };

  const grouped = WorkspaceStore.buildProjectGroups({ projects, summaries, nativeWorkspaces, includeArchived: true });
  assert.equal(grouped.pinned.length, 1);
  assert.equal(grouped.pinned[0].cascadeId, 'c-1');
  assert.equal(grouped.groups.length, 2);

  const alpha = grouped.groups.find((g) => g.workspaceId === 'proj-alpha');
  const beta = grouped.groups.find((g) => g.workspaceId === 'proj-beta');
  assert.equal(alpha.pathValidation.status, 'ok');
  assert.equal(alpha.activeEnvLabel, 'Local Android');
  assert.equal(alpha.resolvedModel.displayName, 'Gemini 4 Neon');
  assert.equal(alpha.conversations.length, 1);
  assert.equal(alpha.conversations[0].cascadeId, 'c-1');
  assert.equal(alpha.archivedConversations.length, 1);
  assert.equal(beta.pathValidation.status, 'missing');

  assert.equal(grouped.outsideOfProject.length, 1);
  assert.equal(grouped.outsideOfProject[0].cascadeId, 'c-3');

  assert.equal(grouped.archived.length, 1);
  assert.equal(grouped.archived[0].cascadeId, 'c-2');
  assert.equal(grouped.recentWorkspaces[0].workspaceId, 'proj-alpha');
});

test('workspace_store.searchLocal is 100% local (0 model calls) and uses 3-arg AndroidBridge signature', async () => {
  const bridgeCalls = [];
  let fetchCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = () => { fetchCalls += 1; throw new Error('Network/LLM fetch forbidden'); };

  try {
    const mockWindow = {
      __AG_NATIVE_BRIDGE_TOKEN__: 'tok-m4',
      AndroidBridge: {
        searchLocalWorkspaceIndexAsync(tk, payloadJson, reqId) {
          bridgeCalls.push({ tk, payload: JSON.parse(payloadJson), reqId });
          queueMicrotask(() => mockWindow.__agyEnvCb(reqId, JSON.stringify({
            ok: true,
            localOnly: true,
            modelCalls: 0,
            files: [{ workspaceId: 'ws-a', relativePath: 'src/Main.java', fullPath: '/tmp/a/src/Main.java', name: 'Main.java' }]
          })));
        }
      }
    };

    const vmCtx = { window: mockWindow, globalThis: mockWindow, console, Promise, setTimeout, clearTimeout, queueMicrotask };
    vm.runInNewContext(fs.readFileSync(WORKSPACE_STORE_PATH, 'utf8'), vmCtx);

    const grouped = vmCtx.window.__agyWorkspaceStore.buildProjectGroups({
      nativeWorkspaces: [
        { workspaceId: 'ws-a', name: 'Main Workspace', projectPath: '/tmp/a', pathValidation: { valid: true, status: 'ok' } }
      ],
      summaries: {
        'c-main': { title: 'Inspect Main.java', trajectoryMetadata: { projectId: 'ws-a' }, lastModifiedTime: 1000 },
        'c-arch': { title: 'Main archived', trajectoryMetadata: { projectId: 'ws-a' }, annotations: { archived: true }, lastModifiedTime: 2000 }
      }
    });

    const res = await vmCtx.window.__agyWorkspaceStore.searchLocal('Main', grouped, { includeArchived: false });
    assert.equal(res.localOnly, true);
    assert.equal(res.modelCalls, 0);
    assert.equal(fetchCalls, 0);
    assert.equal(bridgeCalls.length, 1);
    assert.equal(bridgeCalls[0].tk, 'tok-m4');
    assert.equal(bridgeCalls[0].payload.query, 'Main');
    assert.deepEqual(bridgeCalls[0].payload.workspaceIds, ['ws-a']);
    assert.equal(res.workspaces.length, 1);
    assert.equal(res.conversations.length, 1);
    assert.equal(res.conversations[0].cascadeId, 'c-main');
    assert.equal(res.files.length, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('workspace_store.resumeWorkspace isolates prefs per workspaceId and leaves sibling workspaces & AccountVault untouched', async () => {
  const savedPayloads = [];
  let accountMutations = 0;
  let openedConv = null;
  let composerModelApplied = null;

  const mockBridge = {
    listWorkspacesAndValidateAsync(tk, payloadJson, reqId) {
      queueMicrotask(() => globalThis.__agyEnvCb(reqId, JSON.stringify({
        ok: true,
        workspaces: [
          { workspaceId: 'ws-a', name: 'WS A', projectPath: '/tmp/a', pathValidation: { valid: true, status: 'ok' }, prefs: { modelPreference: 'MODEL_PLACEHOLDER_M532', lastCascadeId: 'conv-a1', lastOpenedAtMs: 100 } },
          { workspaceId: 'ws-b', name: 'WS B', projectPath: '/tmp/b', pathValidation: { valid: true, status: 'ok' }, prefs: { modelPreference: 'MODEL_PLACEHOLDER_M427', lastCascadeId: 'conv-b1', lastOpenedAtMs: 200 } }
        ]
      })));
    },
    saveWorkspacePrefsAsync(tk, payloadJson, reqId) {
      const parsed = JSON.parse(payloadJson);
      savedPayloads.push(parsed);
      queueMicrotask(() => globalThis.__agyEnvCb(reqId, JSON.stringify({ ok: true, workspaceId: parsed.workspaceId, prefs: parsed.prefs })));
    },
    switchAccountAsync() { accountMutations += 1; }
  };

  const store = WorkspaceStore.createWorkspaceStore();
  await store.refresh({ bridge: mockBridge, projects: [], summaries: {} });
  const res = await store.resumeWorkspace('ws-a', {
    bridge: mockBridge,
    nowMs: 9999,
    openConversation: (cid, opts) => { openedConv = { cid, opts }; },
    setComposerModel: (model, wsId) => { composerModelApplied = { model, wsId }; }
  });

  assert.equal(res.ok, true);
  assert.equal(res.modelCalls, 0);
  assert.equal(accountMutations, 0);
  assert.equal(savedPayloads.length, 1);
  assert.equal(savedPayloads[0].workspaceId, 'ws-a');
  assert.equal(savedPayloads[0].prefs.lastOpenedAtMs, 9999);
  assert.deepEqual(openedConv, { cid: 'conv-a1', opts: { project: 'ws-a' } });
  assert.deepEqual(composerModelApplied, { model: 'MODEL_PLACEHOLDER_M532', wsId: 'ws-a' });

  const wsB = store.getState().grouped.groups.find((g) => g.workspaceId === 'ws-b');
  assert.equal(wsB.prefs.modelPreference, 'MODEL_PLACEHOLDER_M427');
  assert.equal(wsB.prefs.lastOpenedAtMs, 200);
});

test('workspace_store preserved action dispatchers enforce delete confirmation and route archive/restore/pin/more', async () => {
  const calls = [];
  const store = WorkspaceStore.createWorkspaceStore();
  const dispatchers = store.createActionDispatchers({
    archiveConversation: async (id) => { calls.push(['archive', id]); },
    restoreConversation: async (id) => { calls.push(['restore', id]); },
    pinConversation: async (id) => { calls.push(['pin', id]); },
    unpinConversation: async (id) => { calls.push(['unpin', id]); },
    deleteCascadeTrajectory: async (id) => { calls.push(['delete', id]); },
    openMoreMenu: (id) => { calls.push(['more', id]); return { opened: true }; }
  });

  await dispatchers.pin('c1');
  await dispatchers.archive('c1');
  await dispatchers.restore('c1');
  dispatchers.openMoreMenu('c1');

  // Unconfirmed delete MUST NOT delete
  const pendingRes = await dispatchers.requestDelete('c1');
  assert.equal(pendingRes.deleted, undefined);
  assert.equal(pendingRes.pendingConfirmation, true);
  assert.equal(calls.some((c) => c[0] === 'delete'), false);

  // Declined confirmation MUST NOT delete
  const declinedRes = await dispatchers.requestDelete('c1', async () => false);
  assert.equal(declinedRes.confirmed, false);
  assert.equal(calls.some((c) => c[0] === 'delete'), false);

  // Explicit confirmation executes delete
  const confirmedRes = await dispatchers.requestDelete('c1', async () => true);
  assert.equal(confirmedRes.deleted, true);
  assert.deepEqual(calls, [
    ['pin', 'c1'],
    ['archive', 'c1'],
    ['restore', 'c1'],
    ['more', 'c1'],
    ['delete', 'c1']
  ]);
});

test('pro_workbench.js renders 3 tabs, 392px-safe containers, >=44px targets, zero backdrop-filter, zh-Hant i18n, and graceful missing-path badge', () => {
  const mock = createMockReact();
  const wsStore = WorkspaceStore.createWorkspaceStore();
  wsStore.recompute = () => {};
  const st = wsStore.getState();
  st.grouped = WorkspaceStore.buildProjectGroups({
    nativeWorkspaces: [
      {
        workspaceId: 'ws-missing',
        name: 'Missing Repo',
        projectPath: '/nonexistent/repo',
        pathValidation: { valid: false, status: 'missing', canonicalPath: '/nonexistent/repo' },
        prefs: { modelPreference: 'MODEL_PLACEHOLDER_M532' }
      }
    ],
    summaries: {
      'c-active': { title: 'Active Task', trajectoryMetadata: { projectId: 'ws-missing' }, lastModifiedTime: 1000 },
      'c-arch': { title: 'Old Archived Task', trajectoryMetadata: { projectId: 'ws-missing' }, annotations: { archived: true }, lastModifiedTime: 500 }
    }
  });
  st.activeWorkspaceId = 'ws-missing';

  const wbSrc = fs.readFileSync(PRO_WORKBENCH_PATH, 'utf8');
  const wbCodeOnly = wbSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/backdrop-filter|backdropFilter/i.test(wbCodeOnly), false, 'pro_workbench.js must have zero backdrop-filter');

  // Verify English render + tabs + missing path badge + 392px & 44px invariants
  const wb = ProWorkbench.createWorkbenchController();
  wb.registerTab('tasks', TaskStore.renderTasksTab);
  wb.registerTab('git', DiffGit.renderGitTab);
  wb.open({ tab: 'workspaces', workspaceId: 'ws-missing' });

  const treeEn = mock.renderTree(() => wb.renderWorkbench({ E: mock.E, workspaceStore: wsStore }));
  const rootDialog = mock.findAll(treeEn, (n) => n.props && n.props['data-testid'] === 'agy-pro-workbench')[0];
  assert.ok(rootDialog);
  assert.ok(String(rootDialog.props.className).includes('min-w-0'));
  assert.ok(String(rootDialog.props.className).includes('overflow-hidden'));

  const missingBadge = mock.findAll(treeEn, (n) => n.props && n.props['data-testid'] === 'agy-wb-path-badge-ws-missing')[0];
  assert.ok(missingBadge);
  assert.equal(missingBadge.props['data-tone'], 'red');
  assert.equal(missingBadge.children[0], 'Missing');

  const tabBtns = mock.findAll(treeEn, (n) => n.props && n.props.role === 'tab');
  assert.equal(tabBtns.length, 3);
  for (const tb of tabBtns) {
    assert.ok(String(tb.props.className).includes('min-h-[44px]'));
    assert.equal(tb.props.style?.minHeight, '44px');
  }

  const searchInput = mock.findAll(treeEn, (n) => n.props && n.props['data-testid'] === 'agy-wb-search-input')[0];
  assert.ok(searchInput, 'agy-wb-search-input must render in Workspaces tab');
  assert.equal(searchInput.props.style?.minHeight, '44px', 'agy-wb-search-input must enforce inline style.minHeight === 44px');

  const moreBtn = mock.findAll(treeEn, (n) => n.props && n.props['data-testid'] === 'agy-wb-more-c-active')[0];
  assert.ok(moreBtn, 'agy-wb-more-c-active must render for active conversation');
  assert.equal(moreBtn.props.style?.minHeight, '44px');
  assert.equal(moreBtn.props.style?.minWidth, '44px');

  const interactiveNodes = mock.findAll(
    treeEn,
    (n) => typeof n.type === 'string' && (
      n.type === 'button' || n.type === 'input' || n.type === 'select' || n.type === 'textarea' || n.type === 'a' ||
      n.props?.role === 'button' || n.props?.role === 'tab'
    )
  );
  assert.ok(interactiveNodes.length > 0);
  for (const el of interactiveNodes) {
    if (el.props?.role === 'switch') continue; // wrapped in 44px ToggleRow rightWrap
    if (el.props?.role === 'combobox') continue; // wrapped in 44px SettingsSelect wrapper
    assert.equal(el.props?.style?.minHeight, '44px', `Interactive element ${el.props?.['data-testid'] || el.type} must have style.minHeight === '44px'`);
  }

  // Switch to Tasks tab and Git tab cleanly
  wb.setTab('tasks');
  const taskStore = TaskStore.createTaskStore();
  taskStore.ingest({
    type: 'agent_state_update',
    cascadeId: 'c-active',
    payload: { status: 'RUNNING', steps: [{ sourceTrajectoryStepInfo: { stepIndex: 0 }, type: 21, status: 3, runCommand: { commandLine: 'echo ok', exitCode: 0 } }] }
  });
  const treeTasks = mock.renderTree(() => wb.renderWorkbench({ E: mock.E, workspaceStore: wsStore, taskStore }));
  assert.ok(mock.findAll(treeTasks, (n) => n.props && n.props['data-testid'] === 'agy-wb-tasks-tab').length === 1);
  const stepToggle = mock.findAll(treeTasks, (n) => n.props && n.props['data-testid'] === 'agy-wb-step-toggle-0')[0];
  assert.ok(stepToggle);
  assert.equal(stepToggle.props.style?.minHeight, '44px');

  wb.setTab('git');
  const treeGit = mock.renderTree(() => wb.renderWorkbench({ E: mock.E, workspaceStore: wsStore }));
  assert.ok(mock.findAll(treeGit, (n) => n.props && n.props['data-testid'] === 'agy-wb-git-tab').length === 1);

  // Verify zh-Hant i18n rendering inside VM
  const zhWin = {
    __agI18n: { getLang: () => 'zh-Hant', t: (_en, zh) => zh },
    __agySettingsUI: SettingsUI,
    __agyModelCatalog: ModelCatalog,
    __agyWorkspaceStore: wsStore
  };
  const zhCtx = { window: zhWin, globalThis: zhWin, console, Set, Promise, Object, Array, String, Number, Boolean };
  vm.runInNewContext(wbSrc, zhCtx);
  const zhWb = zhWin.__agyProWorkbench.createWorkbenchController();
  zhWb.open({ tab: 'workspaces', workspaceId: 'ws-missing' });
  const zhTree = mock.renderTree(() => zhWb.renderWorkbench({ E: mock.E, workspaceStore: wsStore }));
  const zhText = mock.collectText(zhTree).join(' ');
  assert.ok(zhText.includes('工作台'));
  assert.equal(zhText.includes('專業工作台'), false, 'zh-Hant UI must use 工作台 instead of 專業工作台');
  assert.ok(zhText.includes('工作區'));
  assert.ok(zhText.includes('路徑遺失'));
});

test('Pro Workbench UI refactor: UUID suppression, native tabs/buttons/search/backdrop, verified rx allowlist, and zero color-mix fallback classes', () => {
  const mock = createMockReact();
  const MockRx = (p) => mock.E.createElement('span', { 'data-rx-name': p.name }, p.name);
  const uuidId = '61890731-1fde-4d48-8347-343b58807d47';
  const wsStore = WorkspaceStore.createWorkspaceStore();
  wsStore.recompute = () => {};
  const st = wsStore.getState();
  st.grouped = WorkspaceStore.buildProjectGroups({
    nativeWorkspaces: [
      {
        workspaceId: uuidId,
        name: uuidId,
        projectPath: '',
        pathValidation: { valid: true, status: 'ok', canonicalPath: '' },
        prefs: {}
      },
      {
        workspaceId: 'ws-named',
        name: 'swarm_board',
        projectPath: '/work/swarm_board',
        pathValidation: { valid: true, status: 'ok', canonicalPath: '/work/swarm_board' },
        prefs: {}
      }
    ],
    summaries: {}
  });
  st.activeWorkspaceId = uuidId;

  const wb = ProWorkbench.createWorkbenchController();
  wb.open({ tab: 'workspaces', workspaceId: uuidId });

  // 1. Header suppresses raw 36-char UUID when name is missing or itself a UUID
  const uuidTree = mock.renderTree(() => wb.renderWorkbench({ E: mock.E, rx: MockRx, workspaceStore: wsStore }));
  assert.equal(mock.findAll(uuidTree, (n) => n.props && n.props['data-testid'] === 'agy-wb-active-ws-pill').length, 0);
  const uuidHeaderText = mock.collectText(uuidTree).join(' ');
  assert.equal(uuidHeaderText.includes(uuidId), false, 'Raw 36-char UUID must never leak into visible UI');

  // 2. Human-readable workspace name appears in header pill
  wb.open({ tab: 'workspaces', workspaceId: 'ws-named' });
  const namedTree = mock.renderTree(() => wb.renderWorkbench({ E: mock.E, rx: MockRx, workspaceStore: wsStore }));
  const wsPill = mock.findAll(namedTree, (n) => n.props && n.props['data-testid'] === 'agy-wb-active-ws-pill')[0];
  assert.ok(wsPill);
  assert.equal(wsPill.children[0], 'swarm_board');

  // 3. Header rx icon, search rx icon, close rx icon
  const rxNames = mock.findAll(namedTree, (n) => n.props && n.props['data-rx-name']).map((n) => n.props['data-rx-name']);
  assert.ok(rxNames.includes('folder_open'));
  assert.ok(rxNames.includes('search'));
  assert.ok(rxNames.includes('close'));

  // 4. Native plugin-detail-tab style (no bg-primary on tabs), agy-dialog shadow-lg, backdrop rgba(0, 0, 0, 0.62)
  const dialog = mock.findAll(namedTree, (n) => n.props && n.props['data-testid'] === 'agy-pro-workbench')[0];
  assert.ok(String(dialog.props.className).includes('agy-dialog'));
  assert.ok(String(dialog.props.className).includes('shadow-lg'));

  const tabBtns = mock.findAll(namedTree, (n) => n.props && n.props.role === 'tab');
  for (const tb of tabBtns) {
    assert.equal(String(tb.props.className).includes('bg-primary'), false);
    assert.equal(String(tb.props.className).includes('text-primary-foreground'), false);
  }
  const activeTab = tabBtns.find((b) => b.props['aria-selected'] === true);
  assert.ok(String(activeTab.props.className).includes('bg-secondary'));

  // 5. Restrained UI/R1 accent buttons instead of bg-primary pills
  const resumeBtn = mock.findAll(namedTree, (n) => n.props && n.props['data-testid'] === 'agy-wb-resume-ws-named')[0];
  assert.ok(resumeBtn);
  assert.equal(String(resumeBtn.props.className).includes('bg-primary'), false);
  assert.ok(String(resumeBtn.props.className).includes('agy-wb-btn-accent'));

  // 6. Backdrop opacity 0.62
  const overlayTree = mock.renderTree(() => wb.renderOverlay({ E: mock.E, rx: MockRx, workspaceStore: wsStore }));
  const backdrop = mock.findAll(overlayTree, (n) => n.props && n.props['data-testid'] === 'agy-pro-workbench-backdrop')[0];
  assert.ok(backdrop);
  assert.equal(backdrop.props.style.backgroundColor, 'rgba(0, 0, 0, 0.62)');

  // 7. Verify patch_main.py icon exists in web/main.js qx allowlist & not "workspaces"
  const mainJs = fs.readFileSync(path.join(ROOT, 'web/main.js'), 'utf8');
  const qxMatch = mainJs.match(/var qx="([^"]+)"\.split\(" "\)/);
  assert.ok(qxMatch, 'Must locate qx allowlist in web/main.js');
  const allowlist = new Set(qxMatch[1].split(' '));
  assert.equal(allowlist.has('workspaces'), false);
  assert.ok(allowlist.has('folder_open'));
  assert.ok(allowlist.has('search'));
  assert.ok(allowlist.has('close'));

  const patchMain = fs.readFileSync(PATCH_MAIN_PATH, 'utf8');
  assert.equal(patchMain.includes('rx,{name:"workspaces"}'), false, 'patch_main.py must not use disallowed workspaces icon');
  assert.ok(patchMain.includes('rx,{name:"folder_open"}'));
  assert.ok(patchMain.includes('window.__agI18n.t("Workbench","工作台")'));
  assert.ok(patchMain.includes('selected:Boolean(typeof window!=="undefined"&&window.__agyProWorkbench?.isOpen?.())'));

  // 8. Zero Tailwind v4 color-mix() opacity fallback classes in M4 + SettingsUI files
  for (const p of [SETTINGS_UI_PATH, PRO_WORKBENCH_PATH, TASK_STORE_PATH, DIFF_GIT_PATH, WORKSPACE_STORE_PATH]) {
    const src = fs.readFileSync(p, 'utf8');
    assert.equal(/(?:bg|border|text)-(?:success|warning|error|secondary|primary|muted|info)\/\d+/.test(src), false, `${path.basename(p)} must not use Tailwind v4 color-mix opacity fallback classes`);
  }
});

test('src.manifest, patch_main.py, and generated/main.js preserve existing conversation actions and wire Pro Workbench cleanly', () => {
  const manifest = fs.readFileSync(SRC_MANIFEST_PATH, 'utf8');
  for (const file of [
    'src/patches/web_optimizations/workspace_store.js',
    'src/patches/web_optimizations/task_store.js',
    'src/patches/web_optimizations/workbench_diff_git.js',
    'src/patches/web_optimizations/pro_workbench.js'
  ]) {
    assert.ok(manifest.includes(file), `Missing from web/src.manifest: ${file}`);
  }

  const convActions = fs.readFileSync(CONV_ACTIONS_PATH, 'utf8');
  assert.ok(convActions.includes('conversation-row-sidebar'));
  assert.ok(convActions.includes('data-agy-held'));

  const patchMain = fs.readFileSync(PATCH_MAIN_PATH, 'utf8');
  assert.ok(patchMain.includes('def _patch_archived_shortcut('));
  assert.ok(patchMain.includes('def _patch_pro_workbench('));

  const genMain = fs.readFileSync(GENERATED_MAIN_PATH, 'utf8');
  for (const preserved of [
    'conversation-row-',
    'conversation-archive-button',
    'conversation-restore-button',
    'conversation-pin-button',
    'conversation-kebab',
    'confirm-delete-conversation',
    '"data-agy-archive-shortcut":"true"',
    'customize-archived-only',
    'pro-workbench-button',
    'folder_open',
    '工作台',
    'minHeight:"44px"',
    '__agyProWorkbenchHost',
    '__agyTaskStore',
    '__agyTaskStore?.onStreamState?.(b,"connecting")',
    '__agyTaskStore?.ingestSnapshot?.(conversationId,trajJson,liveSlice,isRunning)',
    '__agyTaskStore?.onStreamState?.(b,k?"reconnecting":"disconnected"'
  ]) {
    assert.ok(genMain.includes(preserved), `Expected anchor/marker missing in web/generated/main.js: ${preserved}`);
  }

  // Ensure ZERO generation RPCs and ZERO backdrop-filter exist in code of our M4 patch files
  for (const p of [WORKSPACE_STORE_PATH, TASK_STORE_PATH, DIFF_GIT_PATH, PRO_WORKBENCH_PATH]) {
    const codeOnly = fs.readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.equal(/SendUserCascadeMessage|StartBattleMode|SendAgentMessage/.test(codeOnly), false, `${path.basename(p)} must never call generation RPCs`);
    assert.equal(/backdrop-filter|backdropFilter/i.test(codeOnly), false, `${path.basename(p)} must have zero backdrop-filter`);
  }
});

test('Pro Workbench live search works via window.__agyWorkspaceStore without injecting deps.workspaceStore and triggers searchLocalWorkspaceIndexAsync', async () => {
  const mock = createMockReact();
  const bridgeCalls = [];
  const wsId = 'ws-live-probe';
  const convId = '11111111-2222-4333-8444-555555555555';

  const mockWindow = {
    __AG_NATIVE_BRIDGE_TOKEN__: 'tok-live',
    __agySettingsUI: SettingsUI,
    __agyModelCatalog: ModelCatalog,
    AndroidBridge: {
      listWorkspacesAndValidateAsync(tk, payloadJson, reqId) {
        bridgeCalls.push(['listWorkspacesAndValidateAsync', tk, JSON.parse(payloadJson)]);
        queueMicrotask(() => mockWindow.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          workspaces: [
            {
              workspaceId: wsId,
              projectId: wsId,
              name: 'Probe Workspace',
              projectPath: '/tmp/probe-ws',
              pathValidation: { valid: true, status: 'ok', canonicalPath: '/tmp/probe-ws' },
              prefs: {}
            }
          ]
        })));
      },
      searchLocalWorkspaceIndexAsync(tk, payloadJson, reqId) {
        const parsed = JSON.parse(payloadJson);
        bridgeCalls.push(['searchLocalWorkspaceIndexAsync', tk, parsed]);
        queueMicrotask(() => mockWindow.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          localOnly: true,
          modelCalls: 0,
          files: [{ workspaceId: wsId, relativePath: 'src/ProbeTarget.js', name: 'ProbeTarget.js', fullPath: '/tmp/probe-ws/src/ProbeTarget.js' }]
        })));
      }
    }
  };

  const vmCtx = {
    window: mockWindow,
    globalThis: mockWindow,
    console,
    Set,
    Promise,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Date,
    Math,
    JSON,
    setTimeout,
    clearTimeout,
    queueMicrotask
  };

  vm.runInNewContext(fs.readFileSync(WORKSPACE_STORE_PATH, 'utf8'), vmCtx);
  vm.runInNewContext(fs.readFileSync(PRO_WORKBENCH_PATH, 'utf8'), vmCtx);

  await mockWindow.__agyWorkspaceStore.refresh({
    projects: [],
    summaries: {
      [convId]: {
        cascadeId: convId,
        title: 'Probe Live Task',
        trajectoryMetadata: { projectId: wsId },
        lastModifiedTime: 5000
      }
    }
  });

  // 2-arg call directly on window.__agyWorkspaceStore.searchLocal(query, opts)
  const directRes = await mockWindow.__agyWorkspaceStore.searchLocal('Probe', { includeArchived: false });
  assert.equal(directRes.localOnly, true);
  assert.equal(directRes.modelCalls, 0);
  assert.equal(directRes.workspaces.length, 1);
  assert.equal(directRes.conversations.length, 1);
  assert.equal(directRes.files.length, 1);

  // Now test ProWorkbench WITHOUT injecting deps.workspaceStore
  const wb = mockWindow.__agyProWorkbench.createWorkbenchController();
  wb.open({ tab: 'workspaces', workspaceId: wsId });

  let notifyCount = 0;
  let searchDoneResolve;
  const searchDone = new Promise((resolve) => { searchDoneResolve = resolve; });
  wb.subscribe((_snap, uiState) => {
    notifyCount += 1;
    if (uiState.searchResult && uiState.searchResult.query === 'Probe') {
      searchDoneResolve(uiState.searchResult);
    }
  });

  const treeBefore = mock.renderTree(() => wb.renderWorkbench({ E: mock.E }));
  const searchInput = mock.findAll(treeBefore, (n) => n.props && n.props['data-testid'] === 'agy-wb-search-input')[0];
  assert.ok(searchInput);

  // Trigger live search onChange
  searchInput.props.onChange({ target: { value: 'Probe' } });
  const searchRes = await searchDone;
  assert.ok(notifyCount >= 1);
  assert.equal(searchRes.localOnly, true);
  assert.equal(searchRes.modelCalls, 0);
  assert.equal(searchRes.workspaces.length, 1);
  assert.equal(searchRes.conversations.length, 1);
  assert.equal(searchRes.conversations[0].title, 'Probe Live Task');
  assert.equal(searchRes.files.length, 1);
  assert.equal(searchRes.files[0].relativePath, 'src/ProbeTarget.js');

  const indexCalls = bridgeCalls.filter((c) => c[0] === 'searchLocalWorkspaceIndexAsync');
  assert.equal(indexCalls.length, 2, 'Both direct 2-arg searchLocal and UI onChange must invoke searchLocalWorkspaceIndexAsync');
  assert.deepEqual(indexCalls[1][2].workspaceIds, [wsId]);

  const treeAfter = mock.renderTree(() => wb.renderWorkbench({ E: mock.E }));
  assert.equal(mock.findAll(treeAfter, (n) => n.props && n.props['data-testid'] === 'agy-wb-search-convs').length, 1);
  assert.equal(mock.findAll(treeAfter, (n) => n.props && n.props['data-testid'] === 'agy-wb-search-files').length, 1);
  const afterText = mock.collectText(treeAfter).join(' ');
  assert.ok(afterText.includes('Probe Live Task'));
  assert.ok(afterText.includes('src/ProbeTarget.js'));
});

test('Untitled conversations with 36-char UUID cascadeId render localized fallback and zero raw UUIDs in DOM', () => {
  const mock = createMockReact();
  const uuidConvId = 'abcdefab-1234-4123-8123-abcdefabcdef';
  const uuidInTitleId = 'fedcba98-4321-4321-8321-fedcba987654';
  const wsId = 'ws-untitled';

  const grouped = WorkspaceStore.buildProjectGroups({
    nativeWorkspaces: [
      {
        workspaceId: wsId,
        name: 'Clean Workspace',
        projectPath: '/work/clean',
        pathValidation: { valid: true, status: 'ok', canonicalPath: '/work/clean' }
      }
    ],
    summaries: {
      [uuidConvId]: {
        cascadeId: uuidConvId,
        title: '',
        trajectoryMetadata: { projectId: wsId },
        lastModifiedTime: 2000
      },
      [uuidInTitleId]: {
        cascadeId: uuidInTitleId,
        title: uuidInTitleId,
        trajectoryMetadata: { projectId: wsId },
        lastModifiedTime: 1000
      }
    }
  });

  // normalizeSummaryRecord must NOT promote raw 36-char UUID into conv.title
  const wsGroup = grouped.groups.find((g) => g.workspaceId === wsId);
  assert.ok(wsGroup);
  assert.equal(wsGroup.conversations.length, 2);
  assert.equal(wsGroup.conversations[0].title, '');
  assert.equal(wsGroup.conversations[1].title, '');

  const wsStore = WorkspaceStore.createWorkspaceStore();
  wsStore.recompute = () => {};
  wsStore.getState().grouped = grouped;
  wsStore.getState().activeWorkspaceId = wsId;

  const wb = ProWorkbench.createWorkbenchController();
  wb.open({ tab: 'workspaces', workspaceId: wsId });
  const treeEn = mock.renderTree(() => wb.renderWorkbench({ E: mock.E, workspaceStore: wsStore }));
  const textEn = mock.collectText(treeEn).join(' ');
  assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(textEn), false, 'Rendered DOM must contain zero 36-char UUIDs');
  assert.ok(textEn.includes('Untitled Conversation'));

  // Also test zh-Hant localization AND direct conv.title UUID guard in pro_workbench.js
  const zhWin = {
    __agI18n: { getLang: () => 'zh-Hant', t: (_en, zh) => zh },
    __agySettingsUI: SettingsUI,
    __agyModelCatalog: ModelCatalog,
    __agyWorkspaceStore: wsStore
  };
  const zhCtx = { window: zhWin, globalThis: zhWin, console, Set, Promise, Object, Array, String, Number, Boolean };
  vm.runInNewContext(fs.readFileSync(PRO_WORKBENCH_PATH, 'utf8'), zhCtx);

  // Inject a conversation row where conv.title was mutated to a raw UUID bypassing store
  wsGroup.conversations[0].title = uuidConvId;
  const zhWb = zhWin.__agyProWorkbench.createWorkbenchController();
  zhWb.open({ tab: 'workspaces', workspaceId: wsId });
  const zhTree = mock.renderTree(() => zhWb.renderWorkbench({ E: mock.E }));
  const zhText = mock.collectText(zhTree).join(' ');
  assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(zhText), false, 'pro_workbench.js must guard conv.title against raw 36-char UUIDs');
  assert.ok(zhText.includes('未命名對話'));
});

test('Workbench page renders in its parent without a modal portal and keeps long tab content in a focusable scroll region', () => {
  const mock = createMockReact();
  const wb = ProWorkbench.createWorkbenchController();
  let portalCalls = 0;
  for (const tab of ['tasks', 'git']) {
    wb.registerTab(tab, ({E}) => E.createElement('div', null,
      Array.from({length: 80}, (_, i) => E.createElement('div', {'data-testid': 'long-row-' + i}, 'row ' + i))));
    wb.open({tab});
    const tree = mock.renderTree(() => wb.renderPage({E: mock.E,
      gz: {createPortal() {portalCalls++; throw Error('Page must not create a portal');}}}));
    const page = mock.findAll(tree, n => n.props?.['data-testid'] === 'agy-pro-workbench')[0];
    assert.equal(page.props.role, 'region');
    assert.equal(page.props['aria-modal'], undefined);
    assert.equal(page.props.style.height, '100%');
    assert.equal(page.props.style.width, '100%');
    assert.equal(mock.findAll(tree, n => n.props?.['data-testid'] === 'agy-pro-workbench-backdrop').length, 0);
    assert.equal(mock.findAll(tree, n => n.props?.['data-testid'] === 'agy-wb-close-btn').length, 0);
    const body = mock.findAll(tree, n => n.props?.['data-testid'] === 'agy-wb-scroll-region')[0];
    assert.equal(body.props.tabIndex, 0);
    assert.equal(body.props.style.overflowY, 'auto');
    assert.equal(body.props.style.minHeight, 0);
    assert.equal(mock.findAll(body, n => n.props?.['data-testid'] === 'long-row-79').length, 1);
    assert.equal(mock.findAll(tree, n => n.props?.role === 'tab').length, 3);
  }
  assert.equal(portalCalls, 0);
});

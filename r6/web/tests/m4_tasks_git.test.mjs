import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '../..');
const FETCH_REWRITE_PATH = path.join(ROOT, 'web/src/core/fetch-rewrite.js');
const DIFF_WORKER_PATH = path.join(ROOT, 'web/diff_worker.js');
const TASK_STORE_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/task_store.js');
const DIFF_GIT_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/workbench_diff_git.js');
const SETTINGS_UI_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/settings_ui.js');

const TaskStore = require(TASK_STORE_PATH);
const DiffGit = require(DIFF_GIT_PATH);
const DiffWorker = require(DIFF_WORKER_PATH);
const SettingsUI = require(SETTINGS_UI_PATH);

function createMockReact() {
  let stateSlots = [];
  let cursor = 0;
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
        const idx = cursor++;
        if (!(idx in stateSlots)) stateSlots[idx] = typeof init === 'function' ? init() : init;
        return [stateSlots[idx], (v) => { stateSlots[idx] = typeof v === 'function' ? v(stateSlots[idx]) : v; }];
      },
      useEffect() {},
      useRef(init) { return { current: init }; },
      useId() { return 'm4-tg-id'; }
    },
    renderTree(fn, props) { cursor = 0; return resolveNode(fn(props)); },
    findAll
  };
}

test('fetch-rewrite.js preserves Request.signal and aborts immediately without startup retry loop', async () => {
  const calls = [];
  let attemptCount = 0;
  const ac1 = new AbortController();
  const req1 = new Request('file://exa.language_server_pb.LanguageServerService/GetUserStatus', {
    method: 'POST',
    body: '{}',
    signal: ac1.signal
  });

  const sandbox = {
    global: {
      fetch: (url, opts) => {
        attemptCount += 1;
        calls.push({ url, signal: opts.signal });
        ac1.abort('user_stop');
        return Promise.reject(new Error('network_down'));
      },
      __AG_FETCH_REWRITE__: false
    },
    Headers,
    Promise,
    setTimeout,
    clearTimeout,
    DOMException: globalThis.DOMException || Error,
    coreBase: () => 'https://127.0.0.1:45157',
    appendCsrfQuery: (u) => u + '?csrf_token=tok',
    ensureCsrf: () => {},
    warn: () => {}
  };
  vm.runInNewContext(fs.readFileSync(FETCH_REWRITE_PATH, 'utf8'), sandbox);

  await assert.rejects(() => sandbox.global.fetch(req1));
  assert.equal(attemptCount, 1, 'Must abort retry loop immediately once Request.signal is aborted');
  assert.equal(calls[calls.length - 1].signal, req1.signal);
  assert.equal(calls[calls.length - 1].signal.aborted, true);
  assert.equal(calls[calls.length - 1].signal.reason, 'user_stop');

  // 2. Pre-aborted Request rejects immediately with 0 underlying fetch calls
  const acPre = new AbortController();
  acPre.abort('already_aborted');
  const reqPre = new Request('file://exa.language_server_pb.LanguageServerService/StreamAgentStateUpdates', {
    method: 'POST',
    signal: acPre.signal
  });
  const preCountBefore = attemptCount;
  await assert.rejects(() => sandbox.global.fetch(reqPre), (err) => err && err.name === 'AbortError');
  assert.equal(attemptCount, preCountBefore);

  // 3. init.signal overrides Request.signal when provided
  const acInit = new AbortController();
  acInit.abort('init_stop');
  const req3 = new Request('file://exa.language_server_pb.LanguageServerService/GetUserStatus', {
    method: 'POST',
    body: '{}'
  });
  await assert.rejects(() => sandbox.global.fetch(req3, { signal: acInit.signal }), (err) => err && err.name === 'AbortError');
  assert.equal(attemptCount, preCountBefore);
});

test('TaskStore.replay enforces monotonic step status and honest disconnect/reconnecting projection', () => {
  const events = [
    { type: 'stream_state', cascadeId: 'c1', transport: 'connecting', ts: 100 },
    {
      type: 'agent_state_update',
      cascadeId: 'c1',
      ts: 200,
      payload: {
        status: 2, // RUNNING
        steps: [
          { sourceTrajectoryStepInfo: { stepIndex: 0 }, type: 21, status: 3, runCommand: { commandLine: 'echo ok', exitCode: 0 } }, // DONE
          { sourceTrajectoryStepInfo: { stepIndex: 1 }, type: 5, status: 2, fileEdit: { path: 'a.js' } } // RUNNING
        ]
      }
    },
    // Stale frame trying to regress step 0 from DONE (3) back to RUNNING (2)
    {
      type: 'agent_state_update',
      cascadeId: 'c1',
      ts: 250,
      payload: {
        status: 2,
        steps: [
          { sourceTrajectoryStepInfo: { stepIndex: 0 }, type: 21, status: 2 }
        ]
      }
    },
    { type: 'stream_state', cascadeId: 'c1', transport: 'disconnected', error: 'socket closed', ts: 300 }
  ];

  const replayed = TaskStore.replay(events, 'c1');
  assert.equal(replayed.transport, 'disconnected');
  assert.equal(replayed.runStatus, 'RUNNING');
  assert.equal(replayed.stepsByIndex['0'].status, 'DONE', 'Terminal step status MUST NOT regress');
  assert.equal(replayed.stepsByIndex['1'].status, 'RUNNING');

  const display = TaskStore.getDisplayStatus(replayed);
  assert.equal(display.isRunning, false);
  assert.notEqual(display.label, 'running');
  assert.equal(display.label, 'disconnected (last known: running)');
  assert.equal(display.honestWarning, true);

  // Reconnecting state must also never claim "running"
  const reconnecting = TaskStore.replay([
    { type: 'agent_state_update', cascadeId: 'c2', payload: { status: 'RUNNING', steps: [] } },
    { type: 'stream_state', cascadeId: 'c2', transport: 'reconnecting', retryAttempt: 2 }
  ], 'c2');
  const recDisplay = TaskStore.getDisplayStatus(reconnecting);
  assert.equal(recDisplay.isRunning, false);
  assert.notEqual(recDisplay.label, 'running');
  assert.ok(recDisplay.label.startsWith('reconnecting'));

  // Missing reliable event source explicitly labels limitation
  const unverified = TaskStore.getDisplayStatus(null);
  assert.equal(unverified.unverified, true);
  assert.ok(unverified.label.toLowerCase().includes('no live event source'));
});

test('TaskStore recovers after restart and does not regress a resumed tool to stale WAITING', () => {
  const store = TaskStore.createTaskStore();
  const cid = 'restart-fixture';
  const waiting = { sourceTrajectoryStepInfo: { stepIndex: 4 }, type: 21, status: 9,
    runCommand: { commandLine: 'node verify.js' } };
  store.onStreamState(cid, 'connecting');
  store.ingest({ type: 'agent_state_update', cascadeId: cid, payload: { status: 2, steps: [waiting] } });
  assert.equal(store.getTask(cid).steps[0].status, 'WAITING');
  store.onStreamState(cid, 'reconnecting', { retryAttempt: 1 });
  store.ingest({ type: 'agent_state_update', cascadeId: cid, payload: { status: 2, steps: [
    { ...waiting, status: 2 }
  ] } });
  // A late snapshot from before the reconnect must not overwrite the newer RUNNING state.
  store.ingestSnapshot(cid, null, { status: 2, stepsInSlice: [waiting] }, true);
  assert.equal(store.getTask(cid).steps[0].status, 'RUNNING');

  // A fresh store models WebView recreation after app/core restart: the native
  // conversation snapshot restores steps and reliable transport without a new generation.
  const restored = TaskStore.createTaskStore();
  restored.ingestSnapshot(cid, null, { status: 2, stepsInSlice: [
    { ...waiting, status: 2 }
  ] }, true);
  const task = restored.getTask(cid);
  assert.equal(task.transport, 'idle');
  assert.equal(task.hasReliableEventSource, false);
  assert.equal(task.steps[0].status, 'RUNNING');
  assert.equal(task.display.isRunning, false);
  assert.equal(task.display.unverified, true);
});

test('TaskStore shows tool WAITING distinctly and does not imply command success without an exit code', async () => {
  const store = TaskStore.createTaskStore();
  store.ingest({ type: 'agent_state_update', cascadeId: 'wait-fixture', payload: {
    status: 2, steps: [{ sourceTrajectoryStepInfo: { stepIndex: 1 }, type: 21, status: 9,
      runCommand: { commandLine: 'node verify.js', exitCodeUnknown: true } }]
  } });
  const waiting = store.getTask('wait-fixture').steps[0];
  assert.equal(waiting.status, 'WAITING');
  assert.doesNotMatch(waiting.summaryLine, /exit unknown/);
  assert.equal(waiting.exitCode, null);

  store.ingest({ type: 'agent_state_update', cascadeId: 'wait-fixture', payload: {
    status: 2, steps: [{ sourceTrajectoryStepInfo: { stepIndex: 1 }, type: 21, status: 3,
      runCommand: { commandLine: 'node verify.js', exitCodeUnknown: true } }]
  } });
  const doneUnknown = store.getTask('wait-fixture').steps[0];
  assert.equal(doneUnknown.status, 'DONE');
  assert.equal(doneUnknown.exitCode, null);
  assert.match(doneUnknown.summaryLine, /exit unknown/);

  store.ingest({ type: 'agent_state_update', cascadeId: 'wait-fixture', payload: {
    status: 2, steps: [{ sourceTrajectoryStepInfo: { stepIndex: 1 }, type: 21, status: 3,
      runCommand: { commandLine: 'node verify.js', exitCode: 0 } }]
  } });
  const done = store.getTask('wait-fixture').steps[0];
  assert.equal(done.status, 'DONE');
  assert.equal(done.exitCode, 0);
  assert.match(done.summaryLine, /exit 0/);
});

test('TaskStore renders a WAITING tool with an active waiting badge tone', () => {
  const mock = createMockReact();
  const ui = SettingsUI.createSettingsUI({ E: mock.E });
  const store = TaskStore.createTaskStore();
  store.ingest({ type: 'agent_state_update', cascadeId: 'wait-ui', payload: {
    status: 2, steps: [{ sourceTrajectoryStepInfo: { stepIndex: 2 }, type: 102, status: 9 }]
  } });
  const tree = mock.renderTree(() => TaskStore.renderTasksTab({ E: mock.E, ui, taskStore: store, cascadeId: 'wait-ui' }));
  const waitingBadge = mock.findAll(tree, n => n.props?.['data-tone'] === 'orange');
  assert.ok(waitingBadge.length > 0, 'WAITING must be visibly distinct from idle/neutral');
});

test('TaskStore.hasServerCancelConfirmation ignores historical CANCELED steps when cascade runStatus is RUNNING/BUSY/IDLE', () => {
  // Running trajectory with an earlier CANCELED step + subsequent disconnect
  const disconnectedRunning = TaskStore.replay([
    {
      type: 'agent_state_update',
      cascadeId: 'c',
      payload: {
        status: 2, // RUNNING
        steps: [
          { stepIndex: 0, status: 6 }, // CANCELED (historical)
          { stepIndex: 1, status: 2 }  // RUNNING
        ]
      }
    },
    { type: 'stream_state', cascadeId: 'c', transport: 'disconnected' }
  ], 'c');
  assert.notEqual(disconnectedRunning.cancelState, 'confirmed_canceled');
  assert.equal(disconnectedRunning.cancelState, 'none');
  assert.equal(disconnectedRunning.runStatus, 'RUNNING');
  assert.equal(TaskStore.getDisplayStatus(disconnectedRunning).label, 'disconnected (last known: running)');

  // Still connected and running with historical CANCELED step
  const connectedRunning = TaskStore.replay([
    {
      type: 'agent_state_update',
      cascadeId: 'c-conn',
      payload: {
        status: 2,
        steps: [
          { stepIndex: 0, status: 6 },
          { stepIndex: 1, status: 2 }
        ]
      }
    }
  ], 'c-conn');
  assert.equal(connectedRunning.cancelState, 'none');
  assert.equal(TaskStore.getDisplayStatus(connectedRunning).label, 'running');
  assert.equal(TaskStore.getDisplayStatus(connectedRunning).isRunning, true);

  // IDLE cascade with historical CANCELED step but no USER_CANCELED terminationReason
  const idleWithCanceledStep = TaskStore.replay([
    {
      type: 'agent_state_update',
      cascadeId: 'c-idle',
      payload: {
        status: 1, // IDLE
        steps: [
          { stepIndex: 0, status: 6 },
          { stepIndex: 1, status: 3 } // DONE
        ]
      }
    }
  ], 'c-idle');
  assert.equal(idleWithCanceledStep.cancelState, 'none');
  assert.equal(TaskStore.getDisplayStatus(idleWithCanceledStep).label, 'idle');

  // Cascade-level USER_CANCELED terminationReason on IDLE still marks confirmed_canceled
  const userCanceledCascade = TaskStore.replay([
    {
      type: 'agent_state_update',
      cascadeId: 'c-user-cancel',
      payload: {
        status: 'IDLE',
        terminationReason: 'USER_CANCELED',
        steps: [{ stepIndex: 0, status: 6 }]
      }
    }
  ], 'c-user-cancel');
  assert.equal(userCanceledCascade.cancelState, 'confirmed_canceled');
  assert.equal(TaskStore.getDisplayStatus(userCanceledCascade).label, 'Confirmed canceled');
});

test('TaskStore.requestCancel distinguishes unconfirmed stream abort from confirmed server cancellation', async () => {
  const store = TaskStore.createTaskStore();
  let streamAborted = 0;

  // 1. No RPC -> stream_aborted_unconfirmed with verbatim message
  const r1 = await store.requestCancel('c-norpc', {
    hasRpc: false,
    abortStream: () => { streamAborted += 1; }
  });
  assert.equal(streamAborted, 1);
  assert.equal(r1.cancelState, 'stream_aborted_unconfirmed');
  assert.equal(r1.message, 'Stream aborted (core cancellation unconfirmed)');
  assert.equal(store.getTask('c-norpc').display.label, 'Stream aborted (core cancellation unconfirmed)');

  // 2. RPC rejects -> stream_aborted_unconfirmed
  const r2 = await store.requestCancel('c-failrpc', {
    hasRpc: true,
    invokeCancelRpc: async () => { throw new Error('503 unavailable'); }
  });
  assert.equal(r2.cancelState, 'stream_aborted_unconfirmed');
  assert.equal(r2.message, 'Stream aborted (core cancellation unconfirmed)');

  // 3. RPC returns unconfirmed empty object -> stream_aborted_unconfirmed
  const r3 = await store.requestCancel('c-empty', {
    hasRpc: true,
    invokeCancelRpc: async () => ({})
  });
  assert.equal(r3.cancelState, 'stream_aborted_unconfirmed');

  // 4. RPC returns confirmed CANCELING / USER_CANCELED -> confirmed_canceled
  const r4 = await store.requestCancel('c-ok', {
    hasRpc: true,
    invokeCancelRpc: async () => ({ status: 'CANCELING' })
  });
  assert.equal(r4.confirmed, true);
  assert.equal(r4.cancelState, 'confirmed_canceled');
  assert.equal(store.getTask('c-ok').display.label, 'Confirmed canceled');
});

test('TaskStore.summarizeStep produces 1-line tool summaries and defers detailLoader until expandStep', async () => {
  let detailCalls = 0;
  const store = TaskStore.createTaskStore();
  store.ingest({
    type: 'agent_state_update',
    cascadeId: 'c-steps',
    detailLoaderFactory: (raw) => () => {
      detailCalls += 1;
      return `DETAIL:${raw.runCommand ? raw.runCommand.commandLine : 'edit'}`;
    },
    payload: {
      status: 'DONE',
      steps: [
        {
          sourceTrajectoryStepInfo: { stepIndex: 0 },
          type: 21,
          status: 3,
          metadata: { createdAt: '2026-11-28T10:00:00.000Z', completedAt: '2026-11-28T10:00:01.250Z' },
          runCommand: { commandLine: 'npm test', exitCode: 0, exitCodeUnknown: false }
        },
        {
          sourceTrajectoryStepInfo: { stepIndex: 1 },
          type: 5,
          status: 3,
          fileEdit: { path: 'src/a.js' },
          changedFiles: ['src/a.js', 'src/b.js']
        },
        {
          sourceTrajectoryStepInfo: { stepIndex: 2 },
          type: 38,
          status: 3,
          mcpTool: { serverName: 'github', toolCall: { name: 'get_pr' } }
        }
      ]
    }
  });

  const task = store.getTask('c-steps');
  assert.equal(task.steps.length, 3);
  assert.equal(detailCalls, 0, 'detailLoader MUST NOT be invoked before expand');

  assert.equal(task.steps[0].toolName, 'run_command');
  assert.equal(task.steps[0].exitCode, 0);
  assert.equal(task.steps[0].durationMs, 1250);
  assert.ok(task.steps[0].summaryLine.includes('exit 0'));

  assert.equal(task.steps[1].toolName, 'code_action');
  assert.equal(task.steps[1].changedFilesCount, 2);
  assert.ok(task.steps[1].summaryLine.includes('2 files'));

  assert.equal(task.steps[2].toolName, 'mcp:github/get_pr');

  const expanded = await store.expandStep('c-steps', 0);
  assert.equal(detailCalls, 1);
  assert.equal(expanded.detailLoaded, true);
  assert.equal(expanded.detailText, 'DETAIL:npm test');
});

test('diff_worker.js unifiedDiff produces standard unified patch and enforces lazy threshold unless force: true', () => {
  const small = DiffWorker.handleDiffMessage({
    id: 'd1',
    type: 'unifiedDiff',
    path: 'src/hello.js',
    original: 'line1\nline2\nline3\n',
    modified: 'line1\nline2_edited\nline3\nline4\n'
  });
  assert.equal(small.id, 'd1');
  assert.equal(small.type, 'unifiedDiff');
  assert.equal(small.lazyRequired, false);
  assert.equal(small.additions, 2);
  assert.equal(small.deletions, 1);
  assert.ok(small.patchText.includes('--- a/src/hello.js'));
  assert.ok(small.patchText.includes('+++ b/src/hello.js'));
  assert.ok(small.patchText.includes('@@ -1,3 +1,4 @@'));
  assert.ok(small.patchText.includes('-line2'));
  assert.ok(small.patchText.includes('+line2_edited'));

  // Exceed maxBytes -> lazyRequired without running LCS
  const bigStr = 'a'.repeat(500);
  const lazyBytes = DiffWorker.computeUnifiedDiff({
    path: 'big.txt',
    original: 'a',
    modified: bigStr,
    maxBytes: 200
  });
  assert.equal(lazyBytes.lazyRequired, true);
  assert.equal(lazyBytes.reason, 'maxBytes');
  assert.equal(lazyBytes.modifiedBytes, 500);

  // Exceed maxLines -> lazyRequired
  const manyLines = Array.from({ length: 4005 }, (_, i) => `L${i}`).join('\n');
  const lazyLines = DiffWorker.computeUnifiedDiff({
    path: 'long.txt',
    original: 'L0\n',
    modified: manyLines
  });
  assert.equal(lazyLines.lazyRequired, true);
  assert.equal(lazyLines.reason, 'maxLines');
  assert.equal(lazyLines.lineEstimate, 4005);

  // force: true overrides lazy guard
  const forced = DiffWorker.computeUnifiedDiff({
    path: 'big.txt',
    original: 'a\n',
    modified: bigStr + '\n',
    maxBytes: 200,
    force: true
  });
  assert.equal(forced.lazyRequired, false);
  assert.ok(forced.patchText.includes('+' + bigStr));
});

test('workbench_diff_git.js uses positional bridge signatures, handles GIT_UNAVAILABLE, merges unsaved buffers, copies patch, and guards whole-workspace revert', async () => {
  const bridgeCalls = [];
  const mockBridge = {
    workbenchProbeAsync(tk, reqId, wsPath) {
      bridgeCalls.push(['workbenchProbeAsync', tk, wsPath]);
      queueMicrotask(() => globalThis.__agyEnvCb(reqId, JSON.stringify({
        ok: true,
        workspacePath: wsPath,
        gitAvailable: false,
        capability: 'GIT_UNAVAILABLE',
        isGitRepo: false,
        message: 'git binary not installed'
      })));
    },
    workbenchListFilesAsync(tk, reqId, wsPath, relSubdir, maxEntries) {
      bridgeCalls.push(['workbenchListFilesAsync', tk, wsPath, relSubdir, maxEntries]);
      queueMicrotask(() => globalThis.__agyEnvCb(reqId, JSON.stringify({
        ok: true,
        workspacePath: wsPath,
        entries: [{ name: 'notes.txt', relativePath: 'notes.txt', isDirectory: false, sizeBytes: 42 }]
      })));
    },
    workbenchPreviewRevertAsync(tk, reqId, wsPath, pathsJson) {
      bridgeCalls.push(['workbenchPreviewRevertAsync', tk, wsPath, pathsJson]);
      const targets = JSON.parse(pathsJson);
      queueMicrotask(() => globalThis.__agyEnvCb(reqId, JSON.stringify({
        ok: true,
        wholeWorkspaceBlocked: true,
        requiresConfirmation: true,
        blastRadiusCount: targets.length,
        targetFiles: targets,
        previews: targets.map((p) => ({ path: p, status: 'modified', diff: '--- a/' + p }))
      })));
    }
  };

  const ctrl = DiffGit.createDiffGitController();
  const probe = await ctrl.probeWorkspace('/tmp/ws1', {
    bridge: mockBridge,
    trajectoryDiffs: [{ path: 'src/app.js', original: 'const a = 1;\n', modified: 'const a = 2;\n', additions: 1, deletions: 1 }],
    unsavedBuffers: { 'src/app.js': { original: 'const a = 1;\n', modified: 'const a = 3;\n', dirty: true } }
  });

  assert.equal(probe.capability, 'GIT_UNAVAILABLE');
  assert.equal(ctrl.getState().files.length, 1);
  assert.equal(ctrl.getState().files[0].relativePath, 'notes.txt');

  const changed = ctrl.getState().changedFiles;
  assert.equal(changed.length, 1);
  assert.equal(changed[0].hasUnsavedBuffer, true);
  assert.ok(changed[0].sources.includes('agent'));
  assert.ok(changed[0].sources.includes('unsaved'));

  // Select diff -> runs diff_worker unifiedDiff
  const diffRes = await ctrl.selectFileDiff('src/app.js');
  assert.equal(diffRes.lazyRequired, false);
  assert.ok(diffRes.patchText.includes('+const a = 3;'));

  // Copy patch
  let copiedText = '';
  const copyRes = await ctrl.copyActivePatch({ writeText: async (txt) => { copiedText = txt; } });
  assert.equal(copyRes.ok, true);
  assert.equal(copiedText, diffRes.patchText);

  // Whole-workspace revert MUST be blocked client-side before touching bridge
  const blockedDot = await ctrl.previewRevert(['.'], { bridge: mockBridge });
  assert.equal(blockedDot.ok, false);
  assert.equal(blockedDot.wholeWorkspaceBlocked, true);
  const blockedStar = await ctrl.previewRevert(['*'], { bridge: mockBridge });
  assert.equal(blockedStar.wholeWorkspaceBlocked, true);

  // Single-file revert preview computes blastRadiusCount=1 via positional bridge call
  const revPreview = await ctrl.previewRevert(['src/app.js'], { bridge: mockBridge });
  assert.equal(revPreview.ok, true);
  assert.equal(revPreview.blastRadiusCount, 1);
  assert.equal(revPreview.wholeWorkspaceBlocked, true);
  assert.deepEqual(revPreview.targetFiles, ['src/app.js']);

  // Verify UI renders GIT_UNAVAILABLE banner, unsaved badge, diff viewer, Copy Patch, and revert modal
  const mock = createMockReact();
  const ui = SettingsUI.createSettingsUI({ E: mock.E });
  const tree = mock.renderTree(() => DiffGit.renderGitTab({ E: mock.E, ui, diffGitController: ctrl }));
  assert.ok(mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-wb-git-capability-banner').length === 1);
  assert.ok(mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-wb-unsaved-badge').length === 1);
  assert.ok(mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-wb-copy-patch-btn').length === 1);
  assert.ok(mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-wb-revert-preview-modal').length === 1);
  assert.equal(mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-wb-revert-blast-radius')[0].children[0], '1 file(s)');

  // Verify lazyRequired threshold triggers lazy-load stub in UI and force: true loads full diff
  const ctrlLazy = DiffGit.createDiffGitController();
  await ctrlLazy.probeWorkspace('/tmp/ws1', {
    bridge: mockBridge,
    trajectoryDiffs: [{ path: 'big.txt', original: 'a\n', modified: 'b'.repeat(300) + '\n' }]
  });
  const lazyRes = await ctrlLazy.selectFileDiff('big.txt', { maxBytes: 100 });
  assert.equal(lazyRes.lazyRequired, true);
  const lazyTree = mock.renderTree(() => DiffGit.renderGitTab({ E: mock.E, ui, diffGitController: ctrlLazy }));
  assert.ok(mock.findAll(lazyTree, (n) => n.props && n.props['data-testid'] === 'agy-wb-lazy-diff-btn').length === 1);
  const forcedRes = await ctrlLazy.selectFileDiff('big.txt', { maxBytes: 100, force: true });
  assert.equal(forcedRes.lazyRequired, false);
  assert.ok(forcedRes.patchText.includes('+' + 'b'.repeat(300)));
});

test('workbench_diff_git.js and task_store.js localize GIT_UNAVAILABLE and task statuses in zh-Hant and avoid color-mix classes', () => {
  const mock = createMockReact();
  const prevWin = globalThis.window;
  globalThis.window = {
    __agI18n: { getLang: () => 'zh-Hant', t: (_en, zh) => zh },
    __agySettingsUI: SettingsUI
  };

  try {
    const zhCtx = {
      window: globalThis.window,
      globalThis: globalThis.window,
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
      clearTimeout
    };
    vm.runInNewContext(fs.readFileSync(DIFF_GIT_PATH, 'utf8'), zhCtx);
    vm.runInNewContext(fs.readFileSync(TASK_STORE_PATH, 'utf8'), zhCtx);

    const ui = SettingsUI.createSettingsUI({ E: mock.E });
    const dgCtrl = zhCtx.window.__agyWorkbenchDiffGit.createDiffGitController();
    const gitTree = mock.renderTree(() => zhCtx.window.__agyWorkbenchDiffGit.renderGitTab({ E: mock.E, ui, diffGitController: dgCtrl }));
    const banner = mock.findAll(gitTree, (n) => n.props && n.props['data-testid'] === 'agy-wb-git-capability-banner')[0];
    assert.ok(banner);
    assert.equal(banner.props['data-capability'], 'GIT_UNAVAILABLE');
    assert.ok(String(banner.props.className).includes('agy-banner-subtle'));
    assert.equal(String(banner.props.className).includes('bg-secondary/50'), false);
    const gitText = JSON.stringify(banner.children);
    assert.ok(gitText.includes('未偵測到 Git'));
    assert.equal(gitText.includes('GIT_UNAVAILABLE'), false, 'Visible UI must not expose raw GIT_UNAVAILABLE constant');

    const tsStore = zhCtx.window.__agyTaskStore.createTaskStore();
    const uuidCascade = '61890731-1fde-4d48-8347-343b58807d47';
    tsStore.ingest({
      type: 'agent_state_update',
      cascadeId: uuidCascade,
      payload: {
        status: 'RUNNING',
        steps: [{ sourceTrajectoryStepInfo: { stepIndex: 0 }, type: 21, status: 3, runCommand: { commandLine: 'echo ok', exitCode: 0 } }]
      }
    });
    tsStore.onLocalStreamAbort(uuidCascade, 'local_abort');
    const taskTree = mock.renderTree(() => zhCtx.window.__agyTaskStore.renderTasksTab({ E: mock.E, ui, taskStore: tsStore, cascadeId: uuidCascade }));
    const taskRow = mock.findAll(taskTree, (n) => n.props && n.props['data-testid'] === 'agy-wb-task-status-row')[0];
    assert.ok(taskRow);
    const taskJson = JSON.stringify(taskTree);
    assert.equal(taskJson.includes(uuidCascade), false, 'UUID cascadeId should not leak in visible task header');
    assert.ok(taskJson.includes('串流已中止（核心取消未確認）'));
    assert.ok(taskJson.includes('已中斷連線'));
    assert.ok(taskJson.includes('命令正常結束'));
    assert.ok(taskJson.includes('agy-banner-warning'));
    assert.equal(taskJson.includes('bg-warning/15'), false);
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});


test('Diff worker failure is a visible alert rather than no-difference success', () => {
  const mock = createMockReact();
  const ui = SettingsUI.createSettingsUI({ E: mock.E });
  for (const error of ['Diff worker timeout', 'Diff worker unavailable']) {
    const state = Object.assign({}, DiffGit.createDiffGitController().getState(), {
      activeDiff: { path: 'fixture.txt', source: 'worker', error }
    });
    const ctrl = { getState: () => state };
    const tree = mock.renderTree(() => DiffGit.renderGitTab({ E: mock.E, ui, diffGitController: ctrl }));
    const alerts = mock.findAll(tree, n => n.props?.['data-testid'] === 'agy-wb-diff-error');
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].props.role, 'alert');
    assert.equal(mock.findAll(tree, n => n.props?.['data-testid'] === 'agy-wb-diff-patch-text').length, 0);
    assert.equal(mock.findAll(tree, n => n.props?.['data-testid'] === 'agy-wb-copy-patch-btn').length, 0);
  }
});


test('Native workspace errors are visible and never labeled as no changes', () => {
  const mock = createMockReact(), ui = SettingsUI.createSettingsUI({ E: mock.E });
  const state = Object.assign({}, DiffGit.createDiffGitController().getState(), {
    workspacePath: '/fixture', readErrors: { probe: 'Fixture permission denied', files: 'Fixture timeout' },
    probe: { gitAvailable: false, capability: 'ERROR', isGitRepo: false }
  });
  const tree = mock.renderTree(() => DiffGit.renderGitTab({ E: mock.E, ui, diffGitController: { getState: () => state } }));
  const alerts = mock.findAll(tree, n => n.props?.['data-testid'] === 'agy-wb-read-errors');
  assert.equal(alerts.length, 1); assert.equal(alerts[0].props.role, 'alert');
  assert.equal(mock.findAll(tree, n => n.props?.['data-error-source']).length, 2);
  const text = JSON.stringify(tree);
  assert.ok(text.includes('Git status not verified'));
  assert.ok(text.includes('Git changes not loaded'));
  assert.equal(text.includes('No changed files detected'), false);
  assert.equal(text.includes('Git binary unavailable'), false);
});

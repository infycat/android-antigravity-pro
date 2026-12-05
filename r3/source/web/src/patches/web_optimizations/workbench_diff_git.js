/* Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution. */
/**
 * patches/web_optimizations/workbench_diff_git.js
 *
 * Feature #16: File Diff & Read-Only Git Workflows
 * - Honest capability probing (GIT_UNAVAILABLE banner when git is absent)
 * - Unified changed-files list (agent trajectory diffs + git porcelain + unsaved buffers)
 * - Single-file unified diff viewer via web/diff_worker.js + Copy Patch + lazy load
 * - Read-only Git status / diff / log viewer
 * - Revert preview & blast-radius modal blocking whole-workspace wipes
 *
 * Exports window.__agyWorkbenchDiffGit and module.exports.
 */
function __agyInitWorkbenchDiffGit() {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});

  function t(en, zhHant) {
    try {
      var i18n = root.__agI18n;
      if (i18n && typeof i18n.t === 'function') return i18n.t(en, zhHant);
    } catch (_) {}
    return en;
  }

  function getNativeBridge() {
    try {
      return root.Android || root.AndroidBridge || null;
    } catch (_) {
      return null;
    }
  }

  function ensureEnvCbDispatcher() {
    root.__agyEnvCbs = root.__agyEnvCbs || {};
    if (typeof root.__agyEnvCb !== 'function') {
      root.__agyEnvCb = function (id, raw) {
        var fn = root.__agyEnvCbs && root.__agyEnvCbs[id];
        if (fn) {
          delete root.__agyEnvCbs[id];
          try {
            fn(raw ? JSON.parse(raw) : null);
          } catch (e) {
            fn({ ok: false, error: String(e) });
          }
        }
      };
    }
  }

  function callWorkbenchPositional(method, argsAfterReqId, bridgeOverride) {
    return new Promise(function (resolve) {
      try {
        var br = bridgeOverride || getNativeBridge();
        var tk = typeof root.__AG_NATIVE_BRIDGE_TOKEN__ === 'string' ? root.__AG_NATIVE_BRIDGE_TOKEN__ : '';
        var am = String(method || '');
        if (!br || typeof br[am] !== 'function') {
          resolve({ ok: false, unavailable: true, capability: 'BRIDGE_UNAVAILABLE', error: 'Native workbench bridge unavailable' });
          return;
        }
        ensureEnvCbDispatcher();
        var reqId = 'wb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
        var settled = false;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          if (root.__agyEnvCbs && root.__agyEnvCbs[reqId]) delete root.__agyEnvCbs[reqId];
          resolve({ ok: false, timeout: true, error: 'Request timed out' });
        }, 20000);
        root.__agyEnvCbs[reqId] = function (res) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(res || { ok: false, error: 'Empty response' });
        };
        var callArgs = [tk, reqId].concat(argsAfterReqId || []);
        br[am].apply(br, callArgs);
      } catch (ex) {
        resolve({ ok: false, error: String(ex && ex.message ? ex.message : ex) });
      }
    });
  }

  function normalizeRelPath(raw) {
    var s = String(raw || '').trim();
    if (s.indexOf('file://') === 0) {
      s = s.slice(7);
      try { s = decodeURIComponent(s); } catch (_) {}
    }
    return s.replace(/\\/g, '/').replace(/^\.\//, '');
  }

  function isWholeWorkspaceTarget(relPath) {
    var s = String(relPath || '').trim();
    return !s || s === '.' || s === './' || s === '..' || s === '/' || s === '*' || s === '**';
  }

  function computeDiffWithWorker(payload, workerOverride) {
    return new Promise(function (resolve) {
      var msg = Object.assign({
        id: 'ud_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
        type: 'unifiedDiff'
      }, payload || {});

      if (workerOverride && typeof workerOverride.postMessage === 'function') {
        var handled = false, timer;
        var prevOnMsg = workerOverride.onmessage;
        function finishBorrowed(data) {
          if (handled) return;
          handled = true;
          clearTimeout(timer);
          if (workerOverride.onmessage === receiveBorrowed) workerOverride.onmessage = prevOnMsg;
          resolve(data);
        }
        function receiveBorrowed(ev) {
          var data = ev && ev.data ? ev.data : ev;
          if (data && data.id === msg.id) finishBorrowed(data);
          else if (typeof prevOnMsg === 'function') prevOnMsg.call(workerOverride, ev);
        }
        workerOverride.onmessage = receiveBorrowed;
        timer = setTimeout(function () { finishBorrowed({ error: 'Diff worker timeout' }); }, 10000);
        try { workerOverride.postMessage(msg); }
        catch (error) { finishBorrowed({ error: String(error && error.message ? error.message : error) }); }
        return;
      }

      if (typeof Worker === 'function') {
        var w, workerTimer, done = false;
        function finishOwned(data) {
          if (done) return;
          done = true;
          clearTimeout(workerTimer);
          if (w) {
            w.onmessage = null;
            w.onerror = null;
            try { w.terminate(); } catch (_) {}
          }
          resolve(data);
        }
        try {
          w = new Worker('./diff_worker.js');
          w.onmessage = function (ev) {
            var data = ev && ev.data;
            if (data && data.id === msg.id) finishOwned(data);
          };
          w.onerror = function (err) {
            finishOwned({ error: String(err && err.message ? err.message : err) });
          };
          workerTimer = setTimeout(function () { finishOwned({ error: 'Diff worker timeout' }); }, 10000);
          w.postMessage(msg);
        } catch (error) {
          finishOwned({ error: String(error && error.message ? error.message : error) });
        }
        return;
      }

      if (typeof require === 'function') {
        try {
          var dw = require('../../../diff_worker.js');
          if (dw && typeof dw.computeUnifiedDiff === 'function') {
            resolve(Object.assign({ id: msg.id, type: 'unifiedDiff' }, dw.computeUnifiedDiff(msg)));
            return;
          }
        } catch (_) {}
      }

      resolve({ id: msg.id, type: 'unifiedDiff', error: 'Diff worker unavailable' });
    });
  }

  function mergeChangedFiles(input) {
    input = input || {};
    var trajectoryDiffs = Array.isArray(input.trajectoryDiffs) ? input.trajectoryDiffs : [];
    var gitEntries = Array.isArray(input.gitEntries) ? input.gitEntries : [];
    var unsavedBuffers = input.unsavedBuffers && typeof input.unsavedBuffers === 'object' ? input.unsavedBuffers : {};
    var workspaceRoot = normalizeRelPath(input.workspacePath || '');

    var byPath = Object.create(null);
    var order = [];

    function relFor(rawPath) {
      var norm = normalizeRelPath(rawPath);
      if (workspaceRoot && norm.indexOf(workspaceRoot + '/') === 0) {
        return norm.slice(workspaceRoot.length + 1);
      }
      return norm.replace(/^\/+/, '');
    }

    function ensureEntry(rawPath) {
      var p = relFor(rawPath);
      if (!p) return null;
      if (!byPath[p]) {
        byPath[p] = {
          path: p,
          sources: [],
          gitCode: '',
          staged: false,
          unstaged: false,
          untracked: false,
          hasUnsavedBuffer: false,
          additions: 0,
          deletions: 0,
          original: undefined,
          modified: undefined,
          patchText: ''
        };
        order.push(p);
      }
      return byPath[p];
    }

    for (var i = 0; i < trajectoryDiffs.length; i++) {
      var td = trajectoryDiffs[i];
      if (!td || typeof td !== 'object') continue;
      var entry = ensureEntry(td.path || td.filePath || td.fileUri || td.uri);
      if (!entry) continue;
      if (entry.sources.indexOf('agent') === -1) entry.sources.push('agent');
      if (typeof td.additions === 'number') entry.additions = Math.max(entry.additions, td.additions);
      if (typeof td.deletions === 'number') entry.deletions = Math.max(entry.deletions, td.deletions);
      if (td.original !== undefined) entry.original = td.original;
      if (td.modified !== undefined) entry.modified = td.modified;
      if (td.patchText || td.unifiedDiff) entry.patchText = String(td.patchText || td.unifiedDiff);
    }

    for (var j = 0; j < gitEntries.length; j++) {
      var ge = gitEntries[j];
      if (!ge || typeof ge !== 'object') continue;
      var gEntry = ensureEntry(ge.path || ge.filePath);
      if (!gEntry) continue;
      if (gEntry.sources.indexOf('git') === -1) gEntry.sources.push('git');
      var code = String(ge.code || ge.status || '');
      gEntry.gitCode = code;
      if (code === '??' || ge.untracked) {
        gEntry.untracked = true;
      } else {
        var x = ge.stagedCode !== undefined ? String(ge.stagedCode) : code.charAt(0);
        var y = ge.unstagedCode !== undefined ? String(ge.unstagedCode) : code.charAt(1);
        if (ge.staged || (x && x !== ' ' && x !== '?')) gEntry.staged = true;
        if (ge.unstaged || (y && y !== ' ' && y !== '?')) gEntry.unstaged = true;
      }
    }

    var bufKeys = Object.keys(unsavedBuffers);
    for (var k = 0; k < bufKeys.length; k++) {
      var bPath = bufKeys[k];
      var buf = unsavedBuffers[bPath];
      if (!buf || buf.dirty === false) continue;
      var bEntry = ensureEntry(bPath);
      if (!bEntry) continue;
      if (bEntry.sources.indexOf('unsaved') === -1) bEntry.sources.push('unsaved');
      bEntry.hasUnsavedBuffer = true;
      if (buf.original !== undefined) bEntry.original = buf.original;
      if (buf.modified !== undefined) bEntry.modified = buf.modified;
    }

    return order.map(function (p) { return byPath[p]; });
  }

  async function copyPatchText(patchText, clipboardOverride) {
    var text = String(patchText || '');
    if (!text) return { ok: false, error: 'Empty patch' };
    try {
      var clip = clipboardOverride || (typeof navigator !== 'undefined' && navigator.clipboard ? navigator.clipboard : null);
      if (clip && typeof clip.writeText === 'function') {
        await clip.writeText(text);
        return { ok: true, method: 'clipboard' };
      }
    } catch (_) {}

    if (typeof document !== 'undefined' && document.body && typeof document.execCommand === 'function') {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var copied = document.execCommand('copy');
        document.body.removeChild(ta);
        if (copied) return { ok: true, method: 'execCommand' };
      } catch (_) {}
    }
    return { ok: false, error: 'Clipboard unavailable' };
  }

  function createDiffGitController() {
    var listeners = new Set();
    var workspaceVersion = 0, diffVersion = 0, previewVersion = 0;
    var state = {
      workspacePath: '',
      loading: false,
      probe: {
        gitAvailable: false,
        capability: 'GIT_UNAVAILABLE',
        isGitRepo: false,
        branch: '',
        message: 'Probe not run yet'
      },
      files: [],
      changedFiles: [],
      gitLog: [],
      selectedPath: '',
      activeDiff: null,
      revertPreview: null,
      copyFeedback: '',
      error: '',
      readErrors: {}
    };

    function emit() {
      listeners.forEach(function (fn) {
        try { fn(state); } catch (_) {}
      });
    }

    function subscribe(fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.add(fn);
      return function () { listeners.delete(fn); };
    }

    async function probeWorkspace(workspacePath, opts) {
      opts = opts || {};
      var wsPath = String(workspacePath || '').trim();
      var version = ++workspaceVersion;
      ++diffVersion;
      ++previewVersion;
      state.files = [];
      state.changedFiles = [];
      state.gitLog = [];
      state.selectedPath = '';
      state.activeDiff = null;
      state.revertPreview = null;
      state.copyFeedback = '';
      state.probe = { gitAvailable: false, capability: 'PROBING', isGitRepo: false, branch: '', message: 'Probe in progress' };
      state.workspacePath = wsPath;
      state.loading = true;
      state.error = '';
      state.readErrors = {};
      function readFailed(stage, response, valid, fallback) {
        if (response && response.ok !== false && !response.error && !response.unavailable && valid) return false;
        state.readErrors[stage] = String(response && (response.error || response.message) || fallback);
        state.error = Object.keys(state.readErrors).map(function (key) { return state.readErrors[key]; }).join('; ');
        return true;
      }
      emit();

      if (!wsPath) {
        state.probe = {
          gitAvailable: false,
          capability: 'GIT_UNAVAILABLE',
          isGitRepo: false,
          branch: '',
          message: 'No active workspace path'
        };
        state.loading = false;
        emit();
        return state.probe;
      }

      var br = opts.bridge || getNativeBridge();
      var probeRes = await callWorkbenchPositional('workbenchProbeAsync', [wsPath], br);
      if (version !== workspaceVersion) return null;
      if (readFailed('probe', probeRes, probeRes && typeof probeRes.gitAvailable === 'boolean', 'Git capability check failed')) {
        state.probe = { gitAvailable: false, capability: 'ERROR', isGitRepo: false, branch: '', message: state.readErrors.probe };
      } else if (probeRes.capability === 'GIT_UNAVAILABLE' || probeRes.gitAvailable === false) {
        state.probe = {
          gitAvailable: false,
          capability: 'GIT_UNAVAILABLE',
          isGitRepo: false,
          branch: '',
          message: (probeRes && probeRes.message) || 'GIT_UNAVAILABLE: git binary not installed on environment'
        };
      } else {
        state.probe = {
          gitAvailable: Boolean(probeRes.gitAvailable !== false),
          capability: probeRes.capability || 'OK',
          isGitRepo: Boolean(probeRes.isGitRepo),
          branch: String(probeRes.branch || ''),
          message: String(probeRes.message || '')
        };
      }

      // Always keep workspace files + trajectory diffs functional even when GIT_UNAVAILABLE
      var filesRes = await callWorkbenchPositional('workbenchListFilesAsync', [wsPath, '', 200], br);
      if (version !== workspaceVersion) return null;
      if (!readFailed('files', filesRes, filesRes && Array.isArray(filesRes.entries || filesRes.files), 'Workspace file list unavailable')) {
        state.files = filesRes.entries || filesRes.files;
      } else {
        state.files = [];
      }

      var gitEntries = [];
      if (state.probe.gitAvailable && state.probe.isGitRepo) {
        var stRes = await callWorkbenchPositional('workbenchGitStatusAsync', [wsPath], br);
        if (version !== workspaceVersion) return null;
        if (!readFailed('status', stRes, stRes && stRes.gitAvailable !== false && stRes.capability !== 'GIT_UNAVAILABLE' && Array.isArray(stRes.entries), 'Git status unavailable')) {
          gitEntries = stRes.entries;
          if (stRes.branch) state.probe.branch = String(stRes.branch);
        }
        var logRes = await callWorkbenchPositional('workbenchGitLogAsync', [wsPath, 20], br);
        if (version !== workspaceVersion) return null;
        if (readFailed('log', logRes, logRes && logRes.gitAvailable !== false && Array.isArray(logRes.commits || logRes.entries), 'Git log unavailable')) {
          state.gitLog = [];
        } else if (Array.isArray(logRes.commits)) {
          state.gitLog = logRes.commits;
        } else if (logRes && Array.isArray(logRes.entries)) {
          state.gitLog = logRes.entries;
        } else {
          state.gitLog = [];
        }
      } else {
        state.gitLog = [];
      }

      state.changedFiles = mergeChangedFiles({
        workspacePath: wsPath,
        trajectoryDiffs: opts.trajectoryDiffs || [],
        gitEntries: gitEntries,
        unsavedBuffers: opts.unsavedBuffers || {}
      });

      state.loading = false;
      emit();
      return state.probe;
    }

    async function selectFileDiff(entryOrPath, opts) {
      opts = opts || {};
      var entry = typeof entryOrPath === 'string'
        ? (state.changedFiles.find(function (f) { return f.path === entryOrPath; }) || { path: entryOrPath })
        : entryOrPath;
      if (!entry || !entry.path) return null;

      var version = ++diffVersion, workspaceAtStart = workspaceVersion;
      var selectedWorkspace = state.workspacePath;
      function isCurrent() { return version === diffVersion && workspaceAtStart === workspaceVersion; }
      state.activeDiff = null;
      state.selectedPath = entry.path;
      state.copyFeedback = '';
      emit();

      if (entry.original !== undefined || entry.modified !== undefined) {
        var workerRes = await computeDiffWithWorker({
          path: entry.path,
          original: entry.original || '',
          modified: entry.modified || '',
          maxBytes: opts.maxBytes || 262144,
          maxLines: opts.maxLines || 4000,
          force: Boolean(opts.force)
        }, opts.diffWorker);
        if (!isCurrent()) return null;
        state.activeDiff = Object.assign({ path: entry.path, source: 'worker' }, workerRes);
        emit();
        return state.activeDiff;
      }

      if (entry.patchText && !opts.force) {
        state.activeDiff = {
          path: entry.path,
          source: 'trajectory',
          lazyRequired: false,
          additions: entry.additions || 0,
          deletions: entry.deletions || 0,
          patchText: entry.patchText
        };
        emit();
        return state.activeDiff;
      }

      var br = opts.bridge || getNativeBridge();
      if (state.probe.gitAvailable && state.probe.isGitRepo) {
        var maxBytes = opts.force ? 2097152 : (opts.maxBytes || 262144);
        var gitDiff = await callWorkbenchPositional(
          'workbenchGitDiffAsync',
          [selectedWorkspace, entry.path, Boolean(opts.staged), maxBytes],
          br
        );
        if (!isCurrent()) return null;
        state.activeDiff = {
          path: entry.path,
          source: 'git',
          error: !gitDiff || gitDiff.ok === false || gitDiff.error || gitDiff.unavailable
            ? String(gitDiff && gitDiff.error || 'Git diff unavailable') : '',
          lazyRequired: Boolean(gitDiff && (gitDiff.lazyRequired || gitDiff.truncated)),
          truncated: Boolean(gitDiff && gitDiff.truncated),
          patchText: String((gitDiff && (gitDiff.diff || gitDiff.patchText)) || ''),
          additions: Number(gitDiff && gitDiff.additions) || entry.additions || 0,
          deletions: Number(gitDiff && gitDiff.deletions) || entry.deletions || 0,
          totalBytes: Number(gitDiff && gitDiff.totalBytes) || 0
        };
        emit();
        return state.activeDiff;
      }

      // Fallback: pure read-only workspace file preview when git is unavailable
      var fileRead = await callWorkbenchPositional(
        'workbenchReadFileAsync',
        [selectedWorkspace, entry.path, 1, opts.force ? 5000 : 250, Boolean(opts.force)],
        br
      );
      if (!isCurrent()) return null;
      state.activeDiff = {
        path: entry.path,
        source: 'file',
        error: !fileRead || fileRead.ok === false || fileRead.error || fileRead.unavailable
          ? String(fileRead && fileRead.error || 'File preview unavailable') : '',
        lazyRequired: Boolean(fileRead && fileRead.lazyRequired),
        truncated: Boolean(fileRead && fileRead.truncated),
        content: String((fileRead && fileRead.content) || ''),
        patchText: '',
        totalLines: Number(fileRead && fileRead.totalLines) || 0,
        sizeBytes: Number(fileRead && fileRead.sizeBytes) || 0
      };
      emit();
      return state.activeDiff;
    }

    async function previewRevert(targetPaths, opts) {
      opts = opts || {};
      var version = ++previewVersion, workspaceAtStart = workspaceVersion;
      var list = Array.isArray(targetPaths) ? targetPaths : [targetPaths];
      var cleaned = list.map(function (p) { return String(p || '').trim(); }).filter(Boolean);
      if (cleaned.length === 0 || cleaned.some(isWholeWorkspaceTarget)) {
        var blocked = {
          ok: false,
          wholeWorkspaceBlocked: true,
          requiresConfirmation: true,
          blastRadiusCount: 0,
          targetFiles: cleaned,
          error: 'Whole-workspace revert is blocked; select explicit file path(s).'
        };
        state.revertPreview = blocked;
        emit();
        return blocked;
      }

      var br = opts.bridge || getNativeBridge();
      var wsPath = opts.workspacePath || state.workspacePath;
      var nativePreview = await callWorkbenchPositional(
        'workbenchPreviewRevertAsync',
        [wsPath, JSON.stringify(cleaned)],
        br
      );

      if (version !== previewVersion || workspaceAtStart !== workspaceVersion) return null;
      if (nativePreview && nativePreview.unavailable) {
        // Compute local preview from active changedFiles / trajectory diffs if bridge unavailable
        var previews = cleaned.map(function (p) {
          var match = state.changedFiles.find(function (f) { return f.path === p; });
          return {
            path: p,
            status: match ? (match.gitCode || 'modified') : 'modified',
            diff: (match && match.patchText) || ''
          };
        });
        state.revertPreview = {
          ok: true,
          wholeWorkspaceBlocked: true,
          requiresConfirmation: true,
          targetFiles: cleaned,
          blastRadiusCount: cleaned.length,
          previews: previews
        };
        emit();
        return state.revertPreview;
      }

      state.revertPreview = Object.assign({
        requiresConfirmation: true,
        wholeWorkspaceBlocked: true
      }, nativePreview || {});
      if (state.revertPreview.blastRadiusCount === undefined) {
        state.revertPreview.blastRadiusCount = Array.isArray(state.revertPreview.targetFiles)
          ? state.revertPreview.targetFiles.length
          : cleaned.length;
      }
      emit();
      return state.revertPreview;
    }

    function clearRevertPreview() {
      ++previewVersion;
      state.revertPreview = null;
      emit();
    }

    async function copyActivePatch(clipboardOverride) {
      var patch = state.activeDiff && state.activeDiff.patchText;
      var res = await copyPatchText(patch, clipboardOverride);
      state.copyFeedback = res.ok ? t('Patch copied', '已複製修補檔') : t('Copy failed', '複製失敗');
      emit();
      return res;
    }

    return {
      getState: function () { return state; },
      subscribe: subscribe,
      probeWorkspace: probeWorkspace,
      selectFileDiff: selectFileDiff,
      previewRevert: previewRevert,
      clearRevertPreview: clearRevertPreview,
      copyActivePatch: copyActivePatch
    };
  }

  var defaultController = createDiffGitController();

  function renderGitTab(ctx) {
    ctx = ctx || {};
    var E = ctx.E;
    var ui = ctx.ui;
    if (!E || !ui) return null;
    var h = E.createElement;
    var ctrl = ctx.diffGitController || defaultController;
    var st = ctrl.getState();
    var activeWs = ctx.activeWorkspace || null;
    var wsPath = (activeWs && (activeWs.canonicalPath || activeWs.projectPath)) || st.workspacePath || '';

    var gitUnavailable = st.probe.capability === 'GIT_UNAVAILABLE';
    var gitUnknown = !st.probe.gitAvailable && !gitUnavailable;
    var readErrors = st.readErrors || {};

    return h(
      'div',
      { className: 'flex flex-col gap-3 min-w-0', 'data-testid': 'agy-wb-git-tab' },
      h(
        'div',
        {
          role: 'status',
          'data-testid': 'agy-wb-git-capability-banner',
          'data-capability': st.probe.capability || 'UNKNOWN',
          className: 'p-2.5 rounded-lg agy-banner-subtle flex flex-wrap items-center justify-between gap-2 min-w-0'
        },
        h('div', { className: 'flex flex-col min-w-0 flex-1' },
          h('span', { className: 'text-xs font-semibold text-foreground' },
            st.loading ? t('Checking workspace', '正在檢查工作區')
              : gitUnknown ? t('Git status not verified', '尚未確認 Git 狀態')
              : gitUnavailable
              ? t('Git unavailable', '未偵測到 Git')
              : (t('Git Repository', 'Git 儲存庫') + (st.probe.branch ? ' (' + st.probe.branch + ')' : ''))
          ),
          h('span', { className: 'text-[11px] text-muted-foreground break-words' },
            st.loading ? t('Waiting for workspace checks.', '正在等待工作區檢查結果。')
              : gitUnknown ? t('Refresh to check workspace access and Git availability.', '請重新整理以檢查工作區存取權與 Git 狀態。')
              : gitUnavailable
              ? t('Git commands unavailable; available workspace files and agent diffs are shown below.', 'Git 指令目前不可用；下方顯示可取得的工作區檔案與代理差異。')
              : (st.probe.isGitRepo ? t('Read-only Git status, diff & log active.', '唯讀 Git 狀態、差異與紀錄已就緒。') : t('Folder is not a Git repository.', '此目錄並非 Git 儲存庫。'))
          )
        ),
        h(ui.ActionButton, {
          variant: 'secondary',
          size: 'custom',
          className: 'agy-wb-btn',
          'data-testid': 'agy-wb-git-probe-btn',
          onClick: function () { ctrl.probeWorkspace(wsPath, ctx); }
        }, t('Refresh', '重新整理'))
      ),
      Object.keys(readErrors).length
        ? h('div', { role: 'alert', 'data-testid': 'agy-wb-read-errors', className: 'p-2 rounded-lg text-xs agy-banner-error break-words' },
            Object.keys(readErrors).map(function (stage) {
              var labels = { probe: t('Git check', 'Git 檢查'), files: t('Workspace files', '工作區檔案'), status: t('Git changes', 'Git 變更'), log: t('Git log', 'Git 記錄') };
              return h('div', { key: stage, 'data-error-source': stage }, labels[stage] + ': ' + readErrors[stage]);
            }))
        : null,
      h(
        ui.DetailSection,
        {
          title: t('Changed Files', '變更檔案'),
          count: st.changedFiles.length,
          collapsible: false,
          forceExpanded: true,
          'data-testid': 'agy-wb-changed-files-list'
        },
        st.changedFiles.length === 0
          ? h(ui.CardContainer, null, h(ui.SettingsRow, {
              label: st.loading ? t('Loading changes', '正在載入變更')
                : (readErrors.probe || readErrors.status) ? t('Git changes not loaded', '尚未載入 Git 變更')
                : t('No changed files detected', '未偵測到變更檔案'),
              description: wsPath ? wsPath : t('Select a workspace first.', '請先選取工作區。')
            }))
          : h(
              ui.CardContainer,
              null,
              st.changedFiles.map(function (file) {
                var badges = [];
                if (file.staged) badges.push(h(ui.StatusBadge, { key: 'st', text: t('Staged', '已暫存'), tone: 'green' }));
                if (file.unstaged) badges.push(h(ui.StatusBadge, { key: 'un', text: t('Unstaged', '未暫存'), tone: 'orange' }));
                if (file.untracked) badges.push(h(ui.StatusBadge, { key: 'ut', text: t('Untracked', '未追蹤'), tone: 'neutral' }));
                if (file.hasUnsavedBuffer) badges.push(h(ui.StatusBadge, { key: 'us', text: t('Unsaved', '未儲存'), tone: 'red', 'data-testid': 'agy-wb-unsaved-badge' }));

                return h(ui.SettingsRow, {
                  key: file.path,
                  label: file.path,
                  description: '+' + file.additions + ' / -' + file.deletions + (file.gitCode ? (' · ' + file.gitCode) : ''),
                  'data-testid': 'agy-wb-changed-file-' + file.path,
                  extraContent: badges.length ? h('div', { className: 'flex flex-wrap gap-1 pt-1' }, badges) : null,
                  rightElement: h('div', { className: 'flex items-center gap-1.5 shrink-0' },
                    h(ui.ActionButton, {
                      variant: 'secondary',
                      size: 'custom',
                      className: 'agy-wb-btn',
                      'data-testid': 'agy-wb-view-diff-' + file.path,
                      onClick: function () { ctrl.selectFileDiff(file, ctx); }
                    }, t('Diff', '差異')),
                    h(ui.ActionButton, {
                      variant: 'ghost',
                      size: 'custom',
                      className: 'agy-wb-btn',
                      'data-testid': 'agy-wb-preview-revert-' + file.path,
                      onClick: function () { ctrl.previewRevert([file.path], ctx); }
                    }, t('Revert', '還原'))
                  )
                });
              })
            )
      ),
      st.activeDiff
        ? h(
            ui.DetailSection,
            {
              title: t('Diff Viewer', '差異檢視器') + ' · ' + st.activeDiff.path,
              collapsible: false,
              forceExpanded: true,
              'data-testid': 'agy-wb-diff-viewer',
              headerRight: st.activeDiff.patchText
                ? h(ui.ActionButton, {
                    variant: 'secondary',
                    size: 'custom',
                    className: 'agy-wb-btn',
                    'data-testid': 'agy-wb-copy-patch-btn',
                    onClick: function () { ctrl.copyActivePatch(); }
                  }, st.copyFeedback || t('Copy Patch', '複製修補檔'))
                : null
            },
            h(
              ui.CardContainer,
              null,
              st.activeDiff.error
                ? h('div', {
                    role: 'alert',
                    'data-testid': 'agy-wb-diff-error',
                    className: 'm-3 p-2 rounded-lg text-xs agy-banner-error break-words'
                  }, st.activeDiff.error === 'Diff worker timeout'
                    ? t('Diff calculation timed out. Select the file again to retry.', '差異計算逾時，請重新選取檔案再試。')
                    : st.activeDiff.error === 'Diff worker unavailable'
                      ? t('Diff calculation is unavailable. No result was produced.', '差異計算目前不可用，尚未產生結果。')
                      : st.activeDiff.error)
                : st.activeDiff.lazyRequired
                ? h('div', { className: 'p-3 flex flex-col gap-2 min-w-0' },
                    h('span', { className: 'text-xs text-warning break-words', 'data-testid': 'agy-wb-lazy-diff-notice' },
                      t('Large diff/file deferred to prevent UI freeze.', '大型差異／檔案已延遲載入以維持介面流暢。')
                    ),
                    h(ui.ActionButton, {
                      variant: 'accent',
                      size: 'custom',
                      className: 'agy-wb-btn',
                      'data-testid': 'agy-wb-lazy-diff-btn',
                      onClick: function () { ctrl.selectFileDiff(st.activeDiff.path, Object.assign({}, ctx, { force: true })); }
                    }, t('Load Full Diff', '載入完整差異'))
                  )
                : h('pre', {
                    'data-testid': 'agy-wb-diff-patch-text',
                    className: 'm-0 p-3 text-[11px] font-mono whitespace-pre-wrap break-all bg-muted max-h-64 overflow-y-auto'
                  }, st.activeDiff.patchText || st.activeDiff.content || t('(No diff content)', '（無差異內容）'))
            )
          )
        : null,
      st.revertPreview
        ? h(
            ui.DetailSection,
            {
              title: t('Revert Preview & Blast Radius', '還原預覽與影響範圍'),
              collapsible: false,
              forceExpanded: true,
              'data-testid': 'agy-wb-revert-preview-modal'
            },
            h(
              ui.CardContainer,
              null,
              h(ui.SettingsRow, {
                label: t('Blast Radius', '影響檔案數'),
                description: (st.revertPreview.targetFiles || []).join(', '),
                rightElement: h(ui.StatusBadge, {
                  text: String(st.revertPreview.blastRadiusCount || 0) + ' ' + t('file(s)', '個檔案'),
                  tone: st.revertPreview.wholeWorkspaceBlocked ? 'orange' : 'neutral',
                  'data-testid': 'agy-wb-revert-blast-radius'
                })
              }),
              st.revertPreview.error
                ? h('div', { className: 'mx-3 my-2 p-2 rounded-lg text-xs agy-banner-error break-words' },
                    st.revertPreview.error === 'Whole-workspace revert is blocked; select explicit file path(s).'
                      ? t('Whole-workspace revert is blocked; select explicit file path(s).', '已封鎖整個工作區的還原操作；請選取明確的檔案路徑。')
                      : st.revertPreview.error
                  )
                : null,
              h('div', { className: 'px-3 py-2 flex items-center gap-2 border-t border-border' },
                h(ui.ActionButton, {
                  variant: 'ghost',
                  size: 'custom',
                  className: 'agy-wb-btn',
                  'data-testid': 'agy-wb-revert-close-btn',
                  onClick: function () { ctrl.clearRevertPreview(); }
                }, t('Close Preview', '關閉預覽'))
              )
            )
          )
        : null,
      (!gitUnavailable && st.gitLog.length > 0)
        ? h(
            ui.DetailSection,
            {
              title: t('Recent Git Log (Read-Only)', '最近 Git 紀錄（唯讀）'),
              count: st.gitLog.length,
              collapsible: true,
              defaultCollapsed: true,
              'data-testid': 'agy-wb-git-log-section'
            },
            h(
              ui.CardContainer,
              null,
              st.gitLog.map(function (c, idx) {
                var authorLabel = c.authorName || c.author || '';
                return h(ui.SettingsRow, {
                  key: String(c.hash || idx),
                  label: String(c.subject || c.message || c.hash || ''),
                  description: String((c.shortHash || c.hash || '').slice(0, 8)) + (authorLabel ? (' · ' + authorLabel) : '')
                });
              })
            )
          )
        : null,
      (st.files.length > 0)
        ? h(
            ui.DetailSection,
            {
              title: t('Workspace Files', '工作區檔案'),
              count: st.files.length,
              collapsible: true,
              defaultCollapsed: st.changedFiles.length > 0,
              'data-testid': 'agy-wb-workspace-files-section'
            },
            h(
              ui.CardContainer,
              null,
              st.files.slice(0, 50).map(function (f) {
                var rel = f.relativePath || f.name || '';
                return h(ui.SettingsRow, {
                  key: rel,
                  label: rel,
                  description: f.isDirectory ? t('Directory', '資料夾') : (String(f.sizeBytes || 0) + ' B'),
                  rightElement: !f.isDirectory
                    ? h(ui.ActionButton, {
                        variant: 'ghost',
                        size: 'custom',
                        className: 'agy-wb-btn',
                        'data-testid': 'agy-wb-read-file-' + rel,
                        onClick: function () { ctrl.selectFileDiff({ path: rel }, ctx); }
                      }, t('View', '檢視'))
                    : null
                });
              })
            )
          )
        : null
    );
  }

  function registerWithWorkbench() {
    if (root.__agyProWorkbench && typeof root.__agyProWorkbench.registerTab === 'function') {
      root.__agyProWorkbench.registerTab('git', renderGitTab);
    }
  }

  var api = {
    isWholeWorkspaceTarget: isWholeWorkspaceTarget,
    computeDiffWithWorker: computeDiffWithWorker,
    mergeChangedFiles: mergeChangedFiles,
    copyPatchText: copyPatchText,
    createDiffGitController: createDiffGitController,
    renderGitTab: renderGitTab,
    probeWorkspace: defaultController.probeWorkspace,
    selectFileDiff: defaultController.selectFileDiff,
    previewRevert: defaultController.previewRevert,
    clearRevertPreview: defaultController.clearRevertPreview,
    copyActivePatch: defaultController.copyActivePatch,
    getState: defaultController.getState,
    subscribe: defaultController.subscribe
  };

  root.__agyWorkbenchDiffGit = api;
  registerWithWorkbench();
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
}
__agyInitWorkbenchDiffGit();

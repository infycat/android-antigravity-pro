/**
 * patches/web_optimizations/workspace_store.js
 *
 * Feature #14: Project Grouping, Workspace Path Validation, Local Search Index,
 * Workspace-Isolated Resume, and Preserved Conversation Action Dispatchers.
 *
 * Strictly zero model generation (0 calls to SendUserCascadeMessage / StartBattleMode /
 * SendAgentMessage / auto-title / summary endpoints) and zero AccountVault mutation.
 *
 * Exports window.__agyWorkspaceStore and module.exports.
 */
function __agyInitWorkspaceStore() {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});

  function getModelCatalog() {
    if (root.__agyModelCatalog) return root.__agyModelCatalog;
    if (typeof require === 'function') {
      try { return require('./model_catalog.js'); } catch (_) {}
    }
    return null;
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

  function callNativePayloadAsync(method, payload, bridgeOverride) {
    return new Promise(function (resolve) {
      try {
        var br = bridgeOverride || getNativeBridge();
        var tk = typeof root.__AG_NATIVE_BRIDGE_TOKEN__ === 'string' ? root.__AG_NATIVE_BRIDGE_TOKEN__ : '';
        var am = String(method || '');
        if (am && am.slice(-5) !== 'Async') am = am + 'Async';
        if (!br || typeof br[am] !== 'function') {
          resolve({ ok: false, unavailable: true, error: 'Native workspace bridge unavailable' });
          return;
        }
        ensureEnvCbDispatcher();
        var reqId = 'ws_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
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
        br[am](tk, typeof payload === 'string' ? payload : JSON.stringify(payload || {}), reqId);
      } catch (ex) {
        resolve({ ok: false, error: String(ex && ex.message ? ex.message : ex) });
      }
    });
  }

  function normalizeWorkspacePath(raw) {
    if (!raw) return '';
    var s = String(raw).trim();
    if (!s) return '';
    if (s.indexOf('file://') === 0) {
      s = s.slice(7);
      try { s = decodeURIComponent(s); } catch (_) {}
    }
    // Strip Windows leading slash before drive letter like /C:/foo if present
    if (/^\/[A-Za-z]:[\\/]/.test(s)) {
      s = s.slice(1);
    }
    s = s.replace(/\\/g, '/');
    while (s.length > 1 && s.charAt(s.length - 1) === '/') {
      s = s.slice(0, -1);
    }
    return s;
  }

  function parseTimestampMs(ts) {
    if (typeof ts === 'number') return Number.isFinite(ts) ? ts : 0;
    if (typeof ts === 'string') {
      var parsed = Date.parse(ts);
      return Number.isFinite(parsed) ? parsed : 0;
    }
    if (ts && typeof ts === 'object' && ts.seconds !== undefined) {
      var sec = Number(ts.seconds) || 0;
      var nanos = Number(ts.nanos) || 0;
      return sec * 1000 + Math.floor(nanos / 1e6);
    }
    return 0;
  }

  function extractProjectPaths(projectObj) {
    var p = projectObj && projectObj.project ? projectObj.project : projectObj;
    if (!p || typeof p !== 'object') return [];
    var out = [];
    function pushPath(v) {
      var norm = normalizeWorkspacePath(v);
      if (norm && out.indexOf(norm) === -1) out.push(norm);
    }
    if (p.projectPath) pushPath(p.projectPath);
    if (p.canonicalPath) pushPath(p.canonicalPath);
    if (p.folderUri) pushPath(p.folderUri);
    var resources = p.projectResources && Array.isArray(p.projectResources.resources)
      ? p.projectResources.resources
      : (Array.isArray(p.resources) ? p.resources : []);
    for (var i = 0; i < resources.length; i++) {
      var r = resources[i];
      if (!r || typeof r !== 'object') continue;
      if (r.folderUri) pushPath(r.folderUri);
      if (r.gitFolder && r.gitFolder.folderUri) pushPath(r.gitFolder.folderUri);
      if (r.localFolder && r.localFolder.folderUri) pushPath(r.localFolder.folderUri);
    }
    return out;
  }

  function extractConversationWorkspaces(summary) {
    if (!summary || typeof summary !== 'object') return [];
    var out = [];
    function pushPath(v) {
      var norm = normalizeWorkspacePath(v);
      if (norm && out.indexOf(norm) === -1) out.push(norm);
    }
    var meta = summary.trajectoryMetadata || {};
    var uris = meta.workspaceUris || summary.workspaceUris || [];
    if (Array.isArray(uris)) {
      for (var i = 0; i < uris.length; i++) pushPath(uris[i]);
    }
    var wsList = meta.workspaces || summary.workspaces || [];
    if (Array.isArray(wsList)) {
      for (var j = 0; j < wsList.length; j++) {
        var w = wsList[j];
        if (w && typeof w === 'object') {
          pushPath(w.workspaceFolderAbsoluteUri || w.folderUri || w.path || '');
        } else if (typeof w === 'string') {
          pushPath(w);
        }
      }
    }
    if (summary.workspacePath) pushPath(summary.workspacePath);
    if (summary.projectPath) pushPath(summary.projectPath);
    return out;
  }

  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function isUuid(val) {
    if (!val) return false;
    var s = String(val).trim();
    return UUID_RE.test(s) || UUID_RE.test(s.replace(/^path:/, ''));
  }

  function isGroupedStateObject(val) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
    return Array.isArray(val.groups)
      || Array.isArray(val.outsideOfProject)
      || Array.isArray(val.pinned)
      || Array.isArray(val.archived);
  }

  function normalizeSummaryRecord(id, raw) {
    var s = raw && typeof raw === 'object' ? raw : {};
    var cascadeId = String(s.cascadeId || id || '').trim();
    var ann = s.annotations && typeof s.annotations === 'object' ? s.annotations : {};
    var meta = s.trajectoryMetadata && typeof s.trajectoryMetadata === 'object' ? s.trajectoryMetadata : {};
    var lastMod = Math.max(
      parseTimestampMs(s.lastModifiedTime),
      parseTimestampMs(s.lastUserInputTime),
      parseTimestampMs(s.createdTime),
      parseTimestampMs(ann.lastUserViewTime)
    );
    var workspacePaths = extractConversationWorkspaces(s);
    var candTitle = [s.title, s.summary, meta.title]
      .map(function (v) { return v !== undefined && v !== null ? String(v).trim() : ''; })
      .find(function (v) { return v.length > 0 && !isUuid(v); }) || '';
    var safeTitle = candTitle || ((cascadeId && !isUuid(cascadeId)) ? cascadeId : '');
    return {
      cascadeId: cascadeId,
      title: safeTitle,
      projectId: String(meta.projectId || s.projectId || '').trim(),
      workspacePaths: workspacePaths,
      isArchived: Boolean(ann.archived !== undefined ? ann.archived : s.archived),
      isPinned: Boolean(ann.pinned !== undefined ? ann.pinned : s.pinned),
      isUnread: Boolean(ann.markedAsUnread !== undefined ? ann.markedAsUnread : s.markedAsUnread),
      lastModifiedMs: lastMod,
      status: String(s.status || s.runStatus || 'idle'),
      raw: s
    };
  }

  function deriveWorkspaceId(rawWs) {
    if (!rawWs || typeof rawWs !== 'object') return '';
    if (rawWs.workspaceId) return String(rawWs.workspaceId);
    if (rawWs.projectId) return String(rawWs.projectId);
    if (rawWs.id) return String(rawWs.id);
    var norm = normalizeWorkspacePath(rawWs.canonicalPath || rawWs.projectPath || rawWs.folderUri || '');
    return norm ? ('path:' + norm) : '';
  }

  function resolveModelPref(modelIdOrObj, catalogState) {
    var rawId = typeof modelIdOrObj === 'string'
      ? modelIdOrObj
      : (modelIdOrObj && (modelIdOrObj.rawId || modelIdOrObj.id || modelIdOrObj.modelPreference) || '');
    if (!rawId) return null;
    var mc = getModelCatalog();
    if (mc && typeof mc.resolveModel === 'function') {
      return mc.resolveModel(rawId, catalogState);
    }
    return { rawId: rawId, displayName: rawId, familyId: rawId, isUnknown: false };
  }

  function buildProjectGroups(input) {
    input = input || {};
    var projectsArr = Array.isArray(input.projects) ? input.projects : [];
    var nativeArr = Array.isArray(input.nativeWorkspaces) ? input.nativeWorkspaces : [];
    var catalogState = input.catalogState;
    var includeArchived = Boolean(input.includeArchived);
    var rawSummaries = input.summaries || {};

    var summaryList = [];
    if (Array.isArray(rawSummaries)) {
      for (var si = 0; si < rawSummaries.length; si++) {
        var item = rawSummaries[si];
        if (!item) continue;
        summaryList.push(normalizeSummaryRecord(item.cascadeId || item.id || ('conv_' + si), item));
      }
    } else if (rawSummaries && typeof rawSummaries === 'object') {
      var keys = Object.keys(rawSummaries);
      for (var sk = 0; sk < keys.length; sk++) {
        summaryList.push(normalizeSummaryRecord(keys[sk], rawSummaries[keys[sk]]));
      }
    }

    var workspaceMap = Object.create(null);
    var byProjectId = Object.create(null);
    var byNormPath = Object.create(null);
    var orderedIds = [];

    function upsertWorkspace(entry) {
      var wsId = entry.workspaceId;
      if (!wsId || wsId === 'outside-of-project') return null;
      var existing = workspaceMap[wsId];
      if (!existing) {
        existing = {
          workspaceId: wsId,
          projectId: entry.projectId || wsId,
          name: entry.name || wsId,
          projectPath: entry.projectPath || '',
          folderUri: entry.folderUri || '',
          archived: Boolean(entry.archived),
          activeEnvId: entry.activeEnvId || '',
          activeEnvLabel: entry.activeEnvLabel || '',
          pathValidation: entry.pathValidation || {
            valid: false,
            status: 'unverified',
            canonicalPath: entry.projectPath || '',
            readable: false,
            writable: false,
            isGitRepo: false,
            reason: 'Not yet validated'
          },
          prefs: Object.assign({
            modelPreference: '',
            reasoningEffort: '',
            activeEnvId: '',
            lastCascadeId: '',
            pinned: false,
            lastOpenedAtMs: 0
          }, entry.prefs || {}),
          resolvedModel: null,
          conversations: [],
          archivedConversations: [],
          lastActivityMs: 0
        };
        workspaceMap[wsId] = existing;
        orderedIds.push(wsId);
      } else {
        if (entry.name && (!existing.name || existing.name === existing.workspaceId)) existing.name = entry.name;
        if (entry.projectId && !existing.projectId) existing.projectId = entry.projectId;
        if (entry.projectPath && !existing.projectPath) existing.projectPath = entry.projectPath;
        if (entry.folderUri && !existing.folderUri) existing.folderUri = entry.folderUri;
        if (entry.archived !== undefined && entry.archived) existing.archived = true;
        if (entry.activeEnvId) existing.activeEnvId = entry.activeEnvId;
        if (entry.activeEnvLabel) existing.activeEnvLabel = entry.activeEnvLabel;
        if (entry.pathValidation && entry.pathValidation.status !== 'unverified') {
          existing.pathValidation = Object.assign({}, existing.pathValidation, entry.pathValidation);
        }
        if (entry.prefs) {
          existing.prefs = Object.assign({}, existing.prefs, entry.prefs);
        }
      }

      if (existing.prefs.activeEnvId && !existing.activeEnvId) {
        existing.activeEnvId = existing.prefs.activeEnvId;
      }
      if (existing.prefs.modelPreference) {
        existing.resolvedModel = resolveModelPref(existing.prefs.modelPreference, catalogState);
      }
      if (existing.projectId) byProjectId[existing.projectId] = existing;
      var normP = normalizeWorkspacePath(existing.pathValidation.canonicalPath || existing.projectPath || existing.folderUri);
      if (normP) byNormPath[normP] = existing;
      return existing;
    }

    for (var pi = 0; pi < projectsArr.length; pi++) {
      var rawP = projectsArr[pi];
      var p = rawP && rawP.project ? rawP.project : rawP;
      if (!p || typeof p !== 'object') continue;
      var pid = String(p.id || p.projectId || '').trim();
      if (!pid || pid === 'outside-of-project') continue;
      var paths = extractProjectPaths(p);
      var firstPath = paths[0] || '';
      var envs = p.environments && Array.isArray(p.environments.environments) ? p.environments.environments : [];
      var firstEnv = envs[0] || null;
      var ws = upsertWorkspace({
        workspaceId: pid,
        projectId: pid,
        name: String(p.name || (firstPath ? firstPath.split('/').pop() : '') || pid),
        projectPath: firstPath,
        folderUri: firstPath ? ('file://' + firstPath) : '',
        archived: Boolean(p.archived),
        activeEnvId: firstEnv ? String(firstEnv.id || firstEnv.name || '') : '',
        activeEnvLabel: firstEnv ? String(firstEnv.name || firstEnv.displayName || firstEnv.id || '') : ''
      });
      if (ws) {
        for (var k = 0; k < paths.length; k++) {
          byNormPath[paths[k]] = ws;
        }
      }
    }

    for (var ni = 0; ni < nativeArr.length; ni++) {
      var nw = nativeArr[ni];
      if (!nw || typeof nw !== 'object') continue;
      var nwsId = deriveWorkspaceId(nw);
      if (!nwsId || nwsId === 'outside-of-project') continue;
      var nPath = normalizeWorkspacePath(nw.projectPath || nw.folderUri || (nw.pathValidation && nw.pathValidation.canonicalPath) || '');
      upsertWorkspace({
        workspaceId: nwsId,
        projectId: String(nw.projectId || nwsId),
        name: String(nw.name || (nPath ? nPath.split('/').pop() : '') || nwsId),
        projectPath: nPath,
        folderUri: nw.folderUri || (nPath ? ('file://' + nPath) : ''),
        archived: Boolean(nw.archived),
        activeEnvId: nw.activeEnvId || (nw.prefs && nw.prefs.activeEnvId) || '',
        activeEnvLabel: nw.activeEnvLabel || '',
        pathValidation: nw.pathValidation,
        prefs: nw.prefs
      });
    }

    var pinned = [];
    var outsideOfProject = [];
    var archived = [];

    for (var idx = 0; idx < summaryList.length; idx++) {
      var conv = summaryList[idx];
      var targetWs = null;
      if (conv.projectId && conv.projectId !== 'outside-of-project') {
        targetWs = byProjectId[conv.projectId] || workspaceMap[conv.projectId] || null;
      }
      if (!targetWs && conv.workspacePaths.length > 0) {
        for (var wp = 0; wp < conv.workspacePaths.length; wp++) {
          if (byNormPath[conv.workspacePaths[wp]]) {
            targetWs = byNormPath[conv.workspacePaths[wp]];
            break;
          }
        }
      }
      var convRecord = Object.assign({}, conv, {
        workspaceId: targetWs ? targetWs.workspaceId : '',
        workspaceName: targetWs ? targetWs.name : (conv.projectId === 'outside-of-project' ? 'Outside of Project' : '')
      });

      if (conv.isArchived) {
        archived.push(convRecord);
        if (targetWs) targetWs.archivedConversations.push(convRecord);
        continue;
      }

      if (conv.isPinned) {
        pinned.push(convRecord);
      }

      if (targetWs) {
        targetWs.conversations.push(convRecord);
        if (conv.lastModifiedMs > targetWs.lastActivityMs) {
          targetWs.lastActivityMs = conv.lastModifiedMs;
        }
      } else {
        outsideOfProject.push(convRecord);
      }
    }

    pinned.sort(function (a, b) { return b.lastModifiedMs - a.lastModifiedMs; });
    outsideOfProject.sort(function (a, b) { return b.lastModifiedMs - a.lastModifiedMs; });
    archived.sort(function (a, b) { return b.lastModifiedMs - a.lastModifiedMs; });

    var groups = [];
    for (var oi = 0; oi < orderedIds.length; oi++) {
      var g = workspaceMap[orderedIds[oi]];
      g.conversations.sort(function (a, b) { return b.lastModifiedMs - a.lastModifiedMs; });
      g.archivedConversations.sort(function (a, b) { return b.lastModifiedMs - a.lastModifiedMs; });
      g.lastActivityMs = Math.max(g.lastActivityMs, Number(g.prefs.lastOpenedAtMs) || 0);
      if (!g.archived || includeArchived) {
        groups.push(g);
      }
    }

    groups.sort(function (a, b) {
      var pinDiff = (b.prefs.pinned ? 1 : 0) - (a.prefs.pinned ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      return b.lastActivityMs - a.lastActivityMs;
    });

    var recentWorkspaces = groups.slice().sort(function (a, b) {
      return b.lastActivityMs - a.lastActivityMs;
    });

    return {
      pinned: pinned,
      groups: groups,
      outsideOfProject: outsideOfProject,
      archived: archived,
      archivedCount: archived.length,
      recentWorkspaces: recentWorkspaces
    };
  }

  function matchesQuery(q, fields) {
    if (!q) return true;
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      if (f && String(f).toLowerCase().indexOf(q) !== -1) return true;
    }
    return false;
  }

  async function searchLocal(query, groupedState, opts) {
    opts = opts || {};
    var q = String(query || '').trim().toLowerCase();
    var state = groupedState || { pinned: [], groups: [], outsideOfProject: [], archived: [] };
    var includeArchived = Boolean(opts.includeArchived);
    var workspaceResults = [];
    var conversationResults = [];
    var seenConv = Object.create(null);

    var groups = Array.isArray(state.groups) ? state.groups : [];
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      if (matchesQuery(q, [g.name, g.workspaceId, g.projectId, g.projectPath, g.activeEnvId, g.activeEnvLabel, g.prefs && g.prefs.modelPreference])) {
        workspaceResults.push(g);
      }
      var convs = Array.isArray(g.conversations) ? g.conversations : [];
      for (var j = 0; j < convs.length; j++) {
        var c = convs[j];
        if (!seenConv[c.cascadeId] && matchesQuery(q, [c.title, c.cascadeId, c.workspaceName, c.projectId, c.status])) {
          seenConv[c.cascadeId] = true;
          conversationResults.push(c);
        }
      }
    }

    var outside = Array.isArray(state.outsideOfProject) ? state.outsideOfProject : [];
    for (var k = 0; k < outside.length; k++) {
      var oc = outside[k];
      if (!seenConv[oc.cascadeId] && matchesQuery(q, [oc.title, oc.cascadeId, 'outside of project', oc.status])) {
        seenConv[oc.cascadeId] = true;
        conversationResults.push(oc);
      }
    }

    if (includeArchived && Array.isArray(state.archived)) {
      for (var a = 0; a < state.archived.length; a++) {
        var ac = state.archived[a];
        if (!seenConv[ac.cascadeId] && matchesQuery(q, [ac.title, ac.cascadeId, ac.workspaceName, ac.projectId, 'archived'])) {
          seenConv[ac.cascadeId] = true;
          conversationResults.push(ac);
        }
      }
    }

    var fileResults = [];
    if (Array.isArray(opts.fileMatches)) {
      for (var fm = 0; fm < opts.fileMatches.length; fm++) {
        var fitem = opts.fileMatches[fm];
        if (matchesQuery(q, [fitem.relativePath, fitem.name, fitem.fullPath, fitem.workspaceId])) {
          fileResults.push(fitem);
        }
      }
    } else if (q.length >= 2 && opts.searchFiles !== false) {
      var wsIds = groups.map(function (gItem) { return gItem.workspaceId; }).filter(Boolean);
      if (wsIds.length > 0 && (opts.bridge || getNativeBridge())) {
        var nativeRes = await callNativePayloadAsync('searchLocalWorkspaceIndexAsync', {
          query: query,
          workspaceIds: wsIds,
          maxResults: opts.maxFileResults || 40
        }, opts.bridge);
        if (nativeRes && nativeRes.ok && Array.isArray(nativeRes.files)) {
          fileResults = nativeRes.files;
        }
      }
    }

    return {
      query: String(query || ''),
      localOnly: true,
      modelCalls: 0,
      workspaces: workspaceResults,
      conversations: conversationResults,
      files: fileResults
    };
  }

  function createWorkspaceStore(initialOpts) {
    initialOpts = initialOpts || {};
    var listeners = new Set();
    var state = {
      loading: false,
      error: '',
      nativeWorkspaces: [],
      projects: [],
      summaries: {},
      grouped: buildProjectGroups({}),
      activeWorkspaceId: '',
      activeCascadeId: '',
      pendingDeleteCascadeId: '',
      lastSearch: null,
      bridgeAvailable: false
    };

    function emit() {
      listeners.forEach(function (fn) {
        try { fn(getState()); } catch (_) {}
      });
    }

    function getState() {
      return state;
    }

    function subscribe(fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.add(fn);
      return function () { listeners.delete(fn); };
    }

    function recompute(includeArchived, catalogState) {
      state.grouped = buildProjectGroups({
        projects: state.projects,
        summaries: state.summaries,
        nativeWorkspaces: state.nativeWorkspaces,
        includeArchived: includeArchived,
        catalogState: catalogState
      });
      if (!state.activeWorkspaceId && state.grouped.recentWorkspaces.length > 0) {
        state.activeWorkspaceId = state.grouped.recentWorkspaces[0].workspaceId;
      }
    }

    async function refresh(adapters) {
      adapters = adapters || {};
      state.loading = true;
      state.error = '';
      emit();

      if (adapters.projects !== undefined) {
        state.projects = Array.isArray(adapters.projects) ? adapters.projects : [];
      } else if (adapters.projectManagementService && adapters.projectManagementService.projectsStateProvider) {
        try {
          state.projects = adapters.projectManagementService.projectsStateProvider.getState() || [];
        } catch (_) {}
      }

      if (adapters.summaries !== undefined) {
        state.summaries = adapters.summaries || {};
      } else if (adapters.store && typeof adapters.store.getState === 'function') {
        try {
          var st = adapters.store.getState();
          state.summaries = (st && st.trajectorySummaries && st.trajectorySummaries.summaries) || {};
        } catch (_) {}
      }

      var extraWorkspaces = state.projects.map(function (rawP) {
        var p = rawP && rawP.project ? rawP.project : rawP;
        if (!p) return null;
        var paths = extractProjectPaths(p);
        return {
          workspaceId: p.id || '',
          projectId: p.id || '',
          name: p.name || '',
          projectPath: paths[0] || '',
          folderUri: paths[0] ? ('file://' + paths[0]) : ''
        };
      }).filter(Boolean);

      var br = adapters.bridge || getNativeBridge();
      if (br && typeof br.listWorkspacesAndValidateAsync === 'function') {
        var res = await callNativePayloadAsync('listWorkspacesAndValidateAsync', {
          extraWorkspaces: extraWorkspaces
        }, br);
        state.bridgeAvailable = Boolean(res && !res.unavailable);
        if (res && res.ok && Array.isArray(res.workspaces)) {
          state.nativeWorkspaces = res.workspaces;
        } else if (res && res.error && !res.unavailable) {
          state.error = String(res.error);
        }
      } else {
        state.bridgeAvailable = false;
      }

      recompute(adapters.includeArchived, adapters.catalogState);
      state.loading = false;
      emit();
      return state.grouped;
    }

    async function validatePath(workspaceId, pathOrUri, adapters) {
      adapters = adapters || {};
      var br = adapters.bridge || getNativeBridge();
      var res = await callNativePayloadAsync('validateWorkspacePathAsync', {
        workspaceId: workspaceId,
        path: pathOrUri
      }, br);
      if (res && res.ok && res.pathValidation) {
        var found = false;
        state.nativeWorkspaces = state.nativeWorkspaces.map(function (w) {
          if (deriveWorkspaceId(w) === workspaceId) {
            found = true;
            return Object.assign({}, w, {
              projectPath: res.pathValidation.canonicalPath || normalizeWorkspacePath(pathOrUri),
              folderUri: 'file://' + (res.pathValidation.canonicalPath || normalizeWorkspacePath(pathOrUri)),
              pathValidation: res.pathValidation
            });
          }
          return w;
        });
        if (!found) {
          state.nativeWorkspaces.push({
            workspaceId: workspaceId,
            projectId: workspaceId,
            name: workspaceId,
            projectPath: res.pathValidation.canonicalPath || normalizeWorkspacePath(pathOrUri),
            folderUri: 'file://' + (res.pathValidation.canonicalPath || normalizeWorkspacePath(pathOrUri)),
            pathValidation: res.pathValidation
          });
        }
        recompute(adapters.includeArchived, adapters.catalogState);
        emit();
      }
      return res;
    }

    async function saveWorkspacePrefs(workspaceId, prefsPatch, adapters) {
      adapters = adapters || {};
      if (!workspaceId) return { ok: false, error: 'Missing workspaceId' };
      var target = state.grouped.groups.find(function (g) { return g.workspaceId === workspaceId; });
      var nextPrefs = Object.assign({}, target ? target.prefs : {}, prefsPatch || {});
      var br = adapters.bridge || getNativeBridge();
      var bridgeRes = { ok: true, localOnly: true };
      if (br && typeof br.saveWorkspacePrefsAsync === 'function') {
        bridgeRes = await callNativePayloadAsync('saveWorkspacePrefsAsync', {
          workspaceId: workspaceId,
          prefs: nextPrefs
        }, br);
      }
      // Update ONLY target workspaceId; sibling workspaces and AccountVault remain untouched.
      var updated = false;
      state.nativeWorkspaces = state.nativeWorkspaces.map(function (w) {
        if (deriveWorkspaceId(w) === workspaceId) {
          updated = true;
          return Object.assign({}, w, { prefs: nextPrefs });
        }
        return w;
      });
      if (!updated) {
        state.nativeWorkspaces.push({
          workspaceId: workspaceId,
          projectId: target ? target.projectId : workspaceId,
          name: target ? target.name : workspaceId,
          projectPath: target ? target.projectPath : '',
          folderUri: target ? target.folderUri : '',
          pathValidation: target ? target.pathValidation : undefined,
          prefs: nextPrefs
        });
      }
      recompute(adapters.includeArchived, adapters.catalogState);
      emit();
      return Object.assign({ workspaceId: workspaceId, prefs: nextPrefs }, bridgeRes);
    }

    async function resumeWorkspace(workspaceId, opts) {
      opts = opts || {};
      if (!workspaceId) return { ok: false, error: 'Missing workspaceId', modelCalls: 0 };
      var target = state.grouped.groups.find(function (g) { return g.workspaceId === workspaceId; });
      var targetCascadeId = opts.cascadeId !== undefined
        ? opts.cascadeId
        : (target && target.prefs && target.prefs.lastCascadeId) || (target && target.conversations[0] && target.conversations[0].cascadeId) || '';
      var modelPref = opts.modelPreference !== undefined
        ? opts.modelPreference
        : (target && target.prefs && target.prefs.modelPreference) || '';
      var envId = opts.activeEnvId !== undefined
        ? opts.activeEnvId
        : (target && (target.activeEnvId || (target.prefs && target.prefs.activeEnvId))) || '';

      var nextPrefs = {
        lastOpenedAtMs: opts.nowMs || Date.now(),
        lastCascadeId: targetCascadeId,
        modelPreference: modelPref,
        activeEnvId: envId
      };
      var saved = await saveWorkspacePrefs(workspaceId, nextPrefs, opts);
      state.activeWorkspaceId = workspaceId;
      if (targetCascadeId) state.activeCascadeId = targetCascadeId;
      emit();

      if (typeof opts.setActiveWorkspace === 'function') {
        opts.setActiveWorkspace(target || { workspaceId: workspaceId, projectId: workspaceId });
      }
      if (modelPref && typeof opts.setComposerModel === 'function') {
        opts.setComposerModel(modelPref, workspaceId);
      }
      if (targetCascadeId && typeof opts.openConversation === 'function') {
        opts.openConversation(targetCascadeId, { project: target ? target.projectId : workspaceId });
      } else if (typeof opts.openProject === 'function') {
        opts.openProject(target ? target.projectId : workspaceId, target);
      }

      return {
        ok: Boolean(saved && saved.ok !== false),
        workspaceId: workspaceId,
        prefs: saved.prefs || nextPrefs,
        navigatedCascadeId: targetCascadeId || '',
        modelCalls: 0
      };
    }

    function createActionDispatchers(adapters) {
      adapters = adapters || {};
      return {
        archive: async function (cascadeId) {
          if (!cascadeId) return { ok: false, error: 'Missing cascadeId' };
          if (typeof adapters.archiveConversation === 'function') {
            await adapters.archiveConversation(cascadeId);
            return { ok: true, action: 'archive', cascadeId: cascadeId };
          }
          if (typeof adapters.updateConversationAnnotations === 'function') {
            await adapters.updateConversationAnnotations({
              cascadeIds: [cascadeId],
              annotations: { archived: true }
            });
          }
          if (typeof adapters.forceStopCascadeTree === 'function') {
            try { await adapters.forceStopCascadeTree({ conversationId: cascadeId }); } catch (_) {}
          }
          return { ok: true, action: 'archive', cascadeId: cascadeId };
        },
        restore: async function (cascadeId) {
          if (!cascadeId) return { ok: false, error: 'Missing cascadeId' };
          if (typeof adapters.restoreConversation === 'function') {
            await adapters.restoreConversation(cascadeId);
            return { ok: true, action: 'restore', cascadeId: cascadeId };
          }
          if (typeof adapters.unarchiveParentProject === 'function') {
            try { await adapters.unarchiveParentProject(cascadeId); } catch (_) {}
          }
          if (typeof adapters.updateConversationAnnotations === 'function') {
            await adapters.updateConversationAnnotations({
              cascadeId: cascadeId,
              annotations: { archived: false }
            });
          }
          return { ok: true, action: 'restore', cascadeId: cascadeId };
        },
        pin: async function (cascadeId) {
          if (!cascadeId) return { ok: false, error: 'Missing cascadeId' };
          if (typeof adapters.pinConversation === 'function') {
            await adapters.pinConversation(cascadeId);
            return { ok: true, action: 'pin', cascadeId: cascadeId };
          }
          if (typeof adapters.updateConversationAnnotations === 'function') {
            await adapters.updateConversationAnnotations({
              cascadeId: cascadeId,
              annotations: { pinned: true }
            });
          }
          return { ok: true, action: 'pin', cascadeId: cascadeId };
        },
        unpin: async function (cascadeId) {
          if (!cascadeId) return { ok: false, error: 'Missing cascadeId' };
          if (typeof adapters.unpinConversation === 'function') {
            await adapters.unpinConversation(cascadeId);
            return { ok: true, action: 'unpin', cascadeId: cascadeId };
          }
          if (typeof adapters.updateConversationAnnotations === 'function') {
            await adapters.updateConversationAnnotations({
              cascadeId: cascadeId,
              annotations: { pinned: false }
            });
          }
          return { ok: true, action: 'unpin', cascadeId: cascadeId };
        },
        requestDelete: async function (cascadeId, confirmFn) {
          if (!cascadeId) return { ok: false, confirmed: false, error: 'Missing cascadeId' };
          if (typeof confirmFn !== 'function') {
            state.pendingDeleteCascadeId = cascadeId;
            emit();
            return { ok: false, confirmed: false, pendingConfirmation: true, cascadeId: cascadeId };
          }
          var confirmed = await confirmFn(cascadeId);
          if (confirmed !== true) {
            state.pendingDeleteCascadeId = '';
            emit();
            return { ok: false, confirmed: false, cancelled: true, cascadeId: cascadeId };
          }
          if (typeof adapters.deleteCascadeTrajectory === 'function') {
            await adapters.deleteCascadeTrajectory(cascadeId);
          }
          state.pendingDeleteCascadeId = '';
          emit();
          return { ok: true, confirmed: true, deleted: true, cascadeId: cascadeId };
        },
        confirmDelete: async function (cascadeId) {
          var targetId = cascadeId || state.pendingDeleteCascadeId;
          if (!targetId) return { ok: false, deleted: false, error: 'No pending delete' };
          if (typeof adapters.deleteCascadeTrajectory === 'function') {
            await adapters.deleteCascadeTrajectory(targetId);
          }
          state.pendingDeleteCascadeId = '';
          emit();
          return { ok: true, confirmed: true, deleted: true, cascadeId: targetId };
        },
        cancelDelete: function () {
          state.pendingDeleteCascadeId = '';
          emit();
        },
        openMoreMenu: function (cascadeId, anchorEl) {
          if (typeof adapters.openMoreMenu === 'function') {
            return adapters.openMoreMenu(cascadeId, anchorEl);
          }
          return { cascadeId: cascadeId, opened: true };
        }
      };
    }

    return {
      getState: getState,
      subscribe: subscribe,
      refresh: refresh,
      recompute: recompute,
      validatePath: validatePath,
      saveWorkspacePrefs: saveWorkspacePrefs,
      resumeWorkspace: resumeWorkspace,
      searchLocal: function (query, opts) {
        return searchLocal(query, state.grouped, opts);
      },
      createActionDispatchers: createActionDispatchers
    };
  }

  var defaultStore = createWorkspaceStore();

  var api = {
    normalizeWorkspacePath: normalizeWorkspacePath,
    extractProjectPaths: extractProjectPaths,
    extractConversationWorkspaces: extractConversationWorkspaces,
    buildProjectGroups: buildProjectGroups,
    searchLocal: function (query, groupedOrOpts, maybeOpts) {
      if (arguments.length >= 3) {
        return searchLocal(query, groupedOrOpts, maybeOpts);
      }
      if (isGroupedStateObject(groupedOrOpts)) {
        return searchLocal(query, groupedOrOpts, {});
      }
      return defaultStore.searchLocal(query, groupedOrOpts);
    },
    createWorkspaceStore: createWorkspaceStore,
    getState: defaultStore.getState,
    subscribe: defaultStore.subscribe,
    refresh: defaultStore.refresh,
    recompute: defaultStore.recompute,
    validatePath: defaultStore.validatePath,
    saveWorkspacePrefs: defaultStore.saveWorkspacePrefs,
    resumeWorkspace: defaultStore.resumeWorkspace,
    createActionDispatchers: defaultStore.createActionDispatchers
  };

  root.__agyWorkspaceStore = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
}
__agyInitWorkspaceStore();

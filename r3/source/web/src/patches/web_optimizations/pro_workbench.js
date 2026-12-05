/* Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution. */
/**
 * patches/web_optimizations/pro_workbench.js
 *
 * Unified 3-Tab Pro Workbench Shell (`Workspaces` | `Tasks` | `Changes & Git`)
 * using shared SettingsUI flat-compact components, 392px zero-overflow layout,
 * >=44px touch targets, zero backdrop-filter, and window.__agI18n.t(en, zhHant).
 *
 * Exports window.__agyProWorkbench and module.exports.
 */
function __agyInitProWorkbench() {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});

  function t(en, zhHant) {
    try {
      var i18n = root.__agI18n;
      if (i18n && typeof i18n.t === 'function') return i18n.t(en, zhHant);
    } catch (_) {}
    return en;
  }

  function getSettingsUIModule() {
    if (root.__agySettingsUI) return root.__agySettingsUI;
    if (typeof require === 'function') {
      try { return require('./settings_ui.js'); } catch (_) {}
    }
    return null;
  }

  function getWorkspaceStore() {
    if (root.__agyWorkspaceStore) return root.__agyWorkspaceStore;
    if (typeof require === 'function') {
      try { return require('./workspace_store.js'); } catch (_) {}
    }
    return null;
  }

  function getModelCatalog() {
    if (root.__agyModelCatalog) return root.__agyModelCatalog;
    if (typeof require === 'function') {
      try { return require('./model_catalog.js'); } catch (_) {}
    }
    return null;
  }

  function getTaskStoreModule() {
    if (root.__agyTaskStore) return root.__agyTaskStore;
    if (typeof require === 'function') {
      try { return require('./task_store.js'); } catch (_) {}
    }
    return null;
  }

  function getDiffGitModule() {
    if (root.__agyWorkbenchDiffGit) return root.__agyWorkbenchDiffGit;
    if (typeof require === 'function') {
      try { return require('./workbench_diff_git.js'); } catch (_) {}
    }
    return null;
  }

  function statusToneForPath(pathValidation) {
    var st = pathValidation && pathValidation.status ? String(pathValidation.status) : 'unverified';
    if (st === 'ok') return { tone: 'green', label: t('Valid', '路徑正常') };
    if (st === 'missing') return { tone: 'red', label: t('Missing', '路徑遺失') };
    if (st === 'not_directory' || st === 'inaccessible' || st === 'invalid_uri') {
      return { tone: 'orange', label: t('Inaccessible', '無法存取') };
    }
    return { tone: 'neutral', label: t('Unverified', '未驗證') };
  }

  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function isUuid(val) {
    if (!val) return false;
    var s = String(val).trim();
    return UUID_RE.test(s) || UUID_RE.test(s.replace(/^path:/, ''));
  }

  function humanWorkspaceLabel(ws) {
    if (!ws || typeof ws !== 'object') return t('Local Workspace', '本機工作區');
    var rawName = ws.name ? String(ws.name).trim() : '';
    if (rawName && !isUuid(rawName)) return rawName;
    var p = String(ws.canonicalPath || ws.projectPath || '').trim();
    if (p) {
      var parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
      if (parts.length > 0) return parts[parts.length - 1];
    }
    var wsId = ws.workspaceId ? String(ws.workspaceId).trim() : '';
    if (wsId && !isUuid(wsId)) return wsId;
    return t('Local Workspace', '本機工作區');
  }

  function localizeStatus(raw) {
    var s = String(raw || 'idle').trim().toLowerCase();
    if (s === 'idle' || s === 'unspecified' || !s) return t('Idle', '閒置');
    if (s === 'running' || s === 'busy') return t('Running', '執行中');
    if (s === 'waiting') return t('Waiting', '等待中');
    if (s === 'pending') return t('Pending', '等待中');
    if (s === 'queued') return t('Queued', '排隊中');
    if (s === 'generating') return t('Generating', '生成中');
    if (s === 'completed' || s === 'done') return t('Completed', '已完成');
    if (s === 'failed' || s === 'error') return t('Failed', '失敗');
    if (s === 'canceled' || s === 'cancelled') return t('Canceled', '已取消');
    if (s === 'canceling') return t('Canceling', '取消中');
    if (s === 'interrupted') return t('Interrupted', '已中斷');
    if (s === 'connected') return t('Connected', '已連線');
    if (s === 'connecting') return t('Connecting', '連線中');
    if (s === 'disconnected') return t('Disconnected', '已中斷連線');
    if (s === 'reconnecting') return t('Reconnecting', '重新連線中');
    return String(raw);
  }

  function createWorkbenchController() {
    var listeners = new Set();
    var tabRenderers = Object.create(null);
    var tabRegistrations = Object.create(null);
    var uiState = {
      isOpen: false,
      activeTab: 'workspaces',
      activeWorkspaceId: '',
      activeCascadeId: '',
      searchQuery: '',
      includeArchived: false,
      searchResult: null
    };

    function emit() {
      var snap = getActiveWorkspace();
      listeners.forEach(function (fn) {
        try { fn(snap, uiState); } catch (_) {}
      });
    }

    function subscribe(fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.add(fn);
      return function () { listeners.delete(fn); };
    }

    function registerTab(id, rendererFn) {
      if (!id || typeof rendererFn !== 'function') return function () {};
      var key = String(id);
      var entry = { renderer: rendererFn, previous: tabRegistrations[key], active: true };
      tabRegistrations[key] = entry;
      tabRenderers[key] = rendererFn;
      emit();
      return function () {
        if (!entry.active) return;
        entry.active = false;
        if (tabRegistrations[key] !== entry) return;
        var previous = entry.previous;
        while (previous && !previous.active) previous = previous.previous;
        if (previous) {
          tabRegistrations[key] = previous;
          tabRenderers[key] = previous.renderer;
        } else {
          delete tabRegistrations[key];
          delete tabRenderers[key];
        }
        emit();
      };
    }

    function getActiveWorkspace(wsStoreOverride) {
      var wsStore = wsStoreOverride || getWorkspaceStore();
      var st = wsStore ? wsStore.getState() : null;
      var groups = (st && st.grouped && st.grouped.groups) || [];
      var targetId = uiState.activeWorkspaceId || (st && st.activeWorkspaceId) || '';
      var found = groups.find(function (g) { return g.workspaceId === targetId; }) || groups[0] || null;
      return {
        workspaceId: found ? found.workspaceId : targetId,
        projectId: found ? found.projectId : targetId,
        name: found && found.name ? String(found.name) : '',
        projectPath: found ? found.projectPath : '',
        canonicalPath: found && found.pathValidation ? found.pathValidation.canonicalPath : (found ? found.projectPath : ''),
        pathValidation: found ? found.pathValidation : null,
        activeCascadeId: uiState.activeCascadeId || (st && st.activeCascadeId) || (found && found.prefs && found.prefs.lastCascadeId) || '',
        activeEnvId: found ? (found.activeEnvId || (found.prefs && found.prefs.activeEnvId) || '') : ''
      };
    }

    function open(opts) {
      opts = opts || {};
      uiState.isOpen = true;
      if (opts.tab === 'workspaces' || opts.tab === 'tasks' || opts.tab === 'git') {
        uiState.activeTab = opts.tab;
      }
      if (opts.workspaceId !== undefined) uiState.activeWorkspaceId = String(opts.workspaceId || '');
      if (opts.cascadeId !== undefined) uiState.activeCascadeId = String(opts.cascadeId || '');
      emit();
      // The page lives in the right mobile pane; opening it must reveal that pane.
      try {
        if (typeof root.__agyPagerGetPane === 'function' && root.__agyPagerGetPane() === 'home'
            && typeof root.__agyPagerSetPane === 'function') root.__agyPagerSetPane('chat', true);
      } catch (_) {}

    }

    function close() {
      uiState.isOpen = false;
      emit();
    }

    function setTab(tab) {
      if (tab === 'workspaces' || tab === 'tasks' || tab === 'git') {
        uiState.activeTab = tab;
        emit();
      }
    }

    var searchSeq = 0;

    function setSearchQuery(q, wsStore, extraOpts) {
      uiState.searchQuery = String(q || '');
      var mySeq = ++searchSeq;
      var store = wsStore || getWorkspaceStore();
      if (store && typeof store.searchLocal === 'function') {
        var opts = Object.assign({ includeArchived: uiState.includeArchived }, extraOpts || {});
        Promise.resolve(store.searchLocal(uiState.searchQuery, opts)).then(function (res) {
          if (mySeq !== searchSeq) return;
          uiState.searchResult = res;
          emit();
        });
      } else {
        uiState.searchResult = null;
        emit();
      }
    }

    function setIncludeArchived(val, wsStore) {
      uiState.includeArchived = Boolean(val);
      var store = wsStore || getWorkspaceStore();
      if (store && typeof store.recompute === 'function') {
        store.recompute(uiState.includeArchived);
      }
      if (uiState.searchQuery) {
        setSearchQuery(uiState.searchQuery, store);
      } else {
        emit();
      }
    }

    function buildModelOptions(catalogState) {
      var mc = getModelCatalog();
      if (!mc || typeof mc.listPromptFamilies !== 'function') return [];
      var fams = mc.listPromptFamilies(catalogState);
      var opts = [{ value: '', label: t('Default (Global)', '預設（套用全域）') }];
      for (var i = 0; i < fams.length; i++) {
        var fam = fams[i];
        var val = (fam.ids && fam.ids[0]) || fam.familyId;
        opts.push({ value: val, label: fam.displayName });
      }
      return opts;
    }

    function renderConversationRow(E, ui, conv, dispatchers, isArchivedView) {
      var h = E.createElement;
      var actions = isArchivedView
        ? h('div', { className: 'flex items-center gap-1 shrink-0' },
            h(ui.ActionButton, {
              variant: 'secondary',
              size: 'custom',
              className: 'agy-wb-btn',
              'data-testid': 'agy-wb-restore-' + conv.cascadeId,
              onClick: function () { dispatchers.restore(conv.cascadeId); }
            }, t('Restore', '還原')),
            h(ui.ActionButton, {
              variant: 'ghost',
              size: 'custom',
              className: 'agy-wb-btn',
              'data-testid': 'agy-wb-delete-' + conv.cascadeId,
              onClick: function () { dispatchers.requestDelete(conv.cascadeId); }
            }, t('Delete', '刪除'))
          )
        : h('div', { className: 'flex items-center gap-1 shrink-0' },
            h(ui.ActionButton, {
              variant: 'ghost',
              size: 'custom',
              className: 'agy-wb-btn',
              'data-testid': 'agy-wb-pin-' + conv.cascadeId,
              onClick: function () {
                if (conv.isPinned) dispatchers.unpin(conv.cascadeId);
                else dispatchers.pin(conv.cascadeId);
              }
            }, conv.isPinned ? t('Unpin', '取消釘選') : t('Pin', '釘選')),
            h(ui.ActionButton, {
              variant: 'ghost',
              size: 'custom',
              className: 'agy-wb-btn',
              'data-testid': 'agy-wb-archive-' + conv.cascadeId,
              onClick: function () { dispatchers.archive(conv.cascadeId); }
            }, t('Archive', '封存')),
            h(ui.ActionButton, {
              variant: 'ghost',
              size: 'custom',
              className: 'agy-wb-btn',
              'aria-label': t('More actions', '更多操作'),
              'data-testid': 'agy-wb-more-' + conv.cascadeId,
              style: { minHeight: '44px', minWidth: '44px' },
              onClick: function (ev) { dispatchers.openMoreMenu(conv.cascadeId, ev && ev.currentTarget); }
            }, '⋯'),
            h(ui.ActionButton, {
              variant: 'ghost',
              size: 'custom',
              className: 'agy-wb-btn',
              'data-testid': 'agy-wb-delete-' + conv.cascadeId,
              onClick: function () { dispatchers.requestDelete(conv.cascadeId); }
            }, t('Delete', '刪除'))
          );

      var wsDisplay = conv.workspaceName === 'Outside of Project'
        ? t('Outside of Project', '位於專案外部')
        : (conv.workspaceName && !isUuid(conv.workspaceName) ? conv.workspaceName : '');
      var statusDisplay = localizeStatus(conv.status || 'idle');
      var convTitle = (conv.title && !isUuid(conv.title))
        ? conv.title
        : ((conv.cascadeId && !isUuid(conv.cascadeId)) ? conv.cascadeId : t('Untitled Conversation', '未命名對話'));

      return h(ui.SettingsRow, {
        key: conv.cascadeId,
        label: convTitle,
        description: (wsDisplay ? (wsDisplay + ' · ') : '') + statusDisplay,
        'data-testid': 'agy-wb-conv-' + conv.cascadeId,
        rightElement: actions
      });
    }

    function renderWorkspacesTab(ctx) {
      var E = ctx.E;
      var ui = ctx.ui;
      var h = E.createElement;
      var wsStore = ctx.workspaceStore || getWorkspaceStore();
      var st = wsStore ? wsStore.getState() : { grouped: { pinned: [], groups: [], outsideOfProject: [], archived: [], recentWorkspaces: [] }, pendingDeleteCascadeId: '' };
      var grouped = st.grouped || { pinned: [], groups: [], outsideOfProject: [], archived: [], recentWorkspaces: [] };
      var dispatchers = wsStore && typeof wsStore.createActionDispatchers === 'function'
        ? wsStore.createActionDispatchers(ctx)
        : { archive: function () {}, restore: function () {}, pin: function () {}, unpin: function () {}, requestDelete: function () {}, confirmDelete: function () {}, cancelDelete: function () {}, openMoreMenu: function () {} };
      var modelOpts = buildModelOptions(ctx.catalogState);

      var hasSearch = uiState.searchQuery.trim().length > 0 && uiState.searchResult;
      var displayedGroups = hasSearch ? (uiState.searchResult.workspaces || []) : (grouped.groups || []);
      var displayedConvs = hasSearch ? (uiState.searchResult.conversations || []) : null;
      var displayedFiles = hasSearch ? (uiState.searchResult.files || []) : [];

      return h(
        'div',
        { className: 'flex flex-col gap-3 min-w-0', 'data-testid': 'agy-wb-workspaces-tab' },
        h(
          ui.CardContainer,
          null,
          h('div', { className: 'p-2.5 flex flex-col gap-2 min-w-0' },
            h('div', {
              className: 'agy-wb-search flex items-center gap-2 px-2.5 rounded-lg border border-border bg-secondary min-w-0 w-full focus-within-ring',
              style: { minHeight: '44px', borderRadius: '8px' }
            },
              ctx.rx ? h(ctx.rx, { name: 'search', size: 14, className: 'shrink-0 text-muted-foreground' }) : null,
              h('input', {
                type: 'search',
                value: uiState.searchQuery,
                placeholder: t('Search workspaces, tasks, or local files…', '搜尋工作區、任務或本機檔案…'),
                'aria-label': t('Local search', '本機搜尋'),
                'data-testid': 'agy-wb-search-input',
                onChange: function (ev) { setSearchQuery(ev && ev.target ? ev.target.value : '', wsStore, ctx && ctx.bridge ? { bridge: ctx.bridge } : undefined); },
                className: 'flex-1 min-w-0 min-h-[44px] py-1.5 bg-transparent border-none text-xs text-foreground placeholder:text-muted-foreground outline-none',
                style: { minHeight: '44px' }
              })
            ),
            h('div', {
              'data-testid': 'agy-wb-local-badge',
              className: 'flex items-center gap-1.5 text-[11px] text-muted-foreground px-0.5'
            },
              h('span', { 'aria-hidden': 'true', className: 'w-1.5 h-1.5 rounded-full shrink-0', style: { backgroundColor: '#22c55e' } }),
              h('span', null, t('Local index · 0 model calls', '本機索引 · 0 次模型呼叫'))
            ),
            h(ui.ToggleRow, {
              label: t('Include Archived', '顯示已封存項目'),
              description: t('Keep archived conversations separated from active lists.', '將已封存對話與進行中清單嚴格區隔顯示。'),
              checked: uiState.includeArchived,
              'data-testid': 'agy-wb-include-archived',
              unpadded: true,
              onCheckedChange: function (next) { setIncludeArchived(next, wsStore); }
            })
          )
        ),
        grouped.recentWorkspaces && grouped.recentWorkspaces.length > 0
          ? h(
              ui.DetailSection,
              {
                title: t('Recent Workspaces', '最近工作區'),
                count: grouped.recentWorkspaces.length,
                collapsible: false,
                forceExpanded: true,
                'data-testid': 'agy-wb-recent-workspaces'
              },
              h('div', { className: 'flex flex-wrap gap-1.5 min-w-0' },
                grouped.recentWorkspaces.slice(0, 5).map(function (rw) {
                  var isActive = rw.workspaceId === (uiState.activeWorkspaceId || st.activeWorkspaceId);
                  return h(ui.ActionButton, {
                    key: rw.workspaceId,
                    variant: isActive ? 'accent' : 'secondary',
                    size: 'custom',
                    className: 'agy-wb-btn',
                    'data-testid': 'agy-wb-recent-chip-' + rw.workspaceId,
                    onClick: function () {
                      uiState.activeWorkspaceId = rw.workspaceId;
                      wsStore.resumeWorkspace(rw.workspaceId, ctx);
                      emit();
                    }
                  }, humanWorkspaceLabel(rw));
                })
              )
            )
          : null,
        (!hasSearch && grouped.pinned && grouped.pinned.length > 0)
          ? h(
              ui.DetailSection,
              {
                title: t('Pinned', '已釘選'),
                count: grouped.pinned.length,
                collapsible: true,
                defaultCollapsed: false,
                'data-testid': 'agy-wb-pinned-section'
              },
              h(ui.CardContainer, null, grouped.pinned.map(function (c) {
                return renderConversationRow(E, ui, c, dispatchers, false);
              }))
            )
          : null,
        h(
          ui.DetailSection,
          {
            title: t('Project Workspaces', '專案工作區'),
            count: displayedGroups.length,
            collapsible: false,
            forceExpanded: true,
            'data-testid': 'agy-wb-projects-section'
          },
          displayedGroups.length === 0
            ? h(ui.CardContainer, null, h(ui.SettingsRow, {
                label: t('No workspaces found', '找不到工作區'),
                description: t('Open or pick a project folder to begin.', '開啟或選擇專案資料夾即可開始。')
              }))
            : displayedGroups.map(function (grp) {
                var pv = statusToneForPath(grp.pathValidation);
                var envBadge = (grp.activeEnvLabel && !isUuid(grp.activeEnvLabel))
                  ? grp.activeEnvLabel
                  : ((grp.activeEnvId && !isUuid(grp.activeEnvId)) ? grp.activeEnvId : undefined);
                return h(
                  ui.CardContainer,
                  { key: grp.workspaceId, 'data-testid': 'agy-wb-workspace-' + grp.workspaceId },
                  h(ui.SettingsRow, {
                    label: humanWorkspaceLabel(grp),
                    description: grp.projectPath || grp.folderUri || t('No folder path bound', '尚未綁定資料夾路徑'),
                    badge: envBadge,
                    rightElement: h(ui.StatusBadge, {
                      text: pv.label,
                      tone: pv.tone,
                      'data-testid': 'agy-wb-path-badge-' + grp.workspaceId
                    })
                  }),
                  h('div', { className: 'px-3 py-2 flex flex-wrap items-center gap-2 border-t border-border min-w-0' },
                    h(ui.ActionButton, {
                      variant: 'accent',
                      size: 'custom',
                      className: 'agy-wb-btn',
                      'data-testid': 'agy-wb-resume-' + grp.workspaceId,
                      onClick: function () {
                        uiState.activeWorkspaceId = grp.workspaceId;
                        wsStore.resumeWorkspace(grp.workspaceId, ctx);
                        emit();
                      }
                    }, t('Resume Workspace', '恢復工作現場')),
                    h(ui.ActionButton, {
                      variant: 'secondary',
                      size: 'custom',
                      className: 'agy-wb-btn',
                      'data-testid': 'agy-wb-choose-folder-' + grp.workspaceId,
                      onClick: async function () {
                        var picked = '';
                        if (root.dialog && typeof root.dialog.showOpenDialog === 'function') {
                          try {
                            var res = await root.dialog.showOpenDialog({ properties: ['openDirectory'] });
                            picked = Array.isArray(res && res.filePaths) ? res.filePaths[0] : (typeof res === 'string' ? res : '');
                          } catch (_) {}
                        } else if (root.Android && typeof root.Android.openDirectoryPicker === 'function') {
                          root.Android.openDirectoryPicker(root.__AG_NATIVE_BRIDGE_TOKEN__);
                        }
                        if (picked && wsStore) {
                          await wsStore.validatePath(grp.workspaceId, picked, ctx);
                        }
                      }
                    }, t('Choose Folder', '選擇資料夾')),
                    modelOpts.length > 0
                      ? h('div', { className: 'agy-wb-model-field min-w-[140px] max-w-full', style: { width: '240px', flex: '0 1 240px', minWidth: 0 } },
                          h(ui.SettingsSelect, {
                            value: (grp.prefs && grp.prefs.modelPreference) || '',
                            options: modelOpts,
                            'aria-label': t('Workspace model preference', '工作區偏好模型'),
                            'data-testid': 'agy-wb-model-select-' + grp.workspaceId,
                            onSelect: function (_opt, val) {
                              if (wsStore) wsStore.saveWorkspacePrefs(grp.workspaceId, { modelPreference: val }, ctx);
                            }
                          })
                        )
                      : null
                  ),
                  (!hasSearch && grp.conversations && grp.conversations.length > 0)
                    ? grp.conversations.map(function (c) {
                        return renderConversationRow(E, ui, c, dispatchers, false);
                      })
                    : null
                );
              })
        ),
        (hasSearch && displayedConvs && displayedConvs.length > 0)
          ? h(
              ui.DetailSection,
              {
                title: t('Matching Conversations', '相符的對話'),
                count: displayedConvs.length,
                collapsible: false,
                forceExpanded: true,
                'data-testid': 'agy-wb-search-convs'
              },
              h(ui.CardContainer, null, displayedConvs.map(function (c) {
                return renderConversationRow(E, ui, c, dispatchers, Boolean(c.isArchived));
              }))
            )
          : null,
        (hasSearch && displayedFiles.length > 0)
          ? h(
              ui.DetailSection,
              {
                title: t('Local File Matches', '本機檔案相符項目'),
                count: displayedFiles.length,
                collapsible: false,
                forceExpanded: true,
                'data-testid': 'agy-wb-search-files'
              },
              h(ui.CardContainer, null, displayedFiles.map(function (f, idx) {
                return h(ui.SettingsRow, {
                  key: (f.workspaceId || '') + ':' + (f.relativePath || idx),
                  label: f.relativePath || f.name || '',
                  description: (f.workspaceId && !isUuid(f.workspaceId)) ? f.workspaceId : ''
                });
              }))
            )
          : null,
        (!hasSearch && grouped.outsideOfProject && grouped.outsideOfProject.length > 0)
          ? h(
              ui.DetailSection,
              {
                title: t('Outside of Project', '位於專案外部'),
                count: grouped.outsideOfProject.length,
                collapsible: true,
                defaultCollapsed: true,
                'data-testid': 'agy-wb-outside-section'
              },
              h(ui.CardContainer, null, grouped.outsideOfProject.map(function (c) {
                return renderConversationRow(E, ui, c, dispatchers, false);
              }))
            )
          : null,
        (uiState.includeArchived && grouped.archived && grouped.archived.length > 0)
          ? h(
              ui.DetailSection,
              {
                title: t('Archived', '已封存'),
                count: grouped.archived.length,
                collapsible: true,
                defaultCollapsed: false,
                'data-testid': 'agy-wb-archived-section'
              },
              h(ui.CardContainer, null, grouped.archived.map(function (c) {
                return renderConversationRow(E, ui, c, dispatchers, true);
              }))
            )
          : null,
        st.pendingDeleteCascadeId
          ? h(
              'div',
              {
                role: 'dialog',
                'aria-modal': 'true',
                'data-testid': 'agy-wb-delete-confirm-modal',
                className: 'p-3 rounded-xl border agy-border-red bg-card flex flex-col gap-2 min-w-0'
              },
              h('span', { className: 'text-sm font-semibold text-foreground' }, t('Delete Conversation', '刪除對話')),
              h('span', { className: 'text-xs text-muted-foreground break-words' },
                t('Are you sure you want to delete this conversation? This action cannot be undone.', '確定要刪除此對話嗎？此操作無法復原。')
              ),
              h('div', { className: 'flex items-center gap-2 pt-1' },
                h(ui.ActionButton, {
                  variant: 'ghost',
                  size: 'custom',
                  className: 'agy-wb-btn',
                  'data-testid': 'agy-wb-cancel-delete-btn',
                  onClick: function () { dispatchers.cancelDelete(); }
                }, t('Cancel', '取消')),
                h(ui.ActionButton, {
                  variant: 'danger',
                  size: 'custom',
                  className: 'agy-wb-btn',
                  'data-testid': 'agy-wb-confirm-delete-btn',
                  onClick: function () { dispatchers.confirmDelete(st.pendingDeleteCascadeId); }
                }, t('Delete', '刪除'))
              )
            )
          : null
      );
    }

    function renderWorkbench(deps) {
      deps = deps || {};
      var E = deps.E;
      if (!E || typeof E.createElement !== 'function') return null;
      var sui = getSettingsUIModule();
      if (!sui || typeof sui.createSettingsUI !== 'function') return null;
      var ui = sui.createSettingsUI(deps);
      var h = E.createElement;

      var isPage = deps.presentation === 'page';
      var activeWs = getActiveWorkspace(deps.workspaceStore);
      var pathInfo = statusToneForPath(activeWs.pathValidation);

      var tabs = [
        { id: 'workspaces', label: t('Workspaces', '工作區') },
        { id: 'tasks', label: t('Tasks', '任務') },
        { id: 'git', label: t('Changes & Git', '變更與 Git') }
      ];

      var activeTabContent = null;
      var tabCtx = Object.assign({}, deps, {
        E: E,
        ui: ui,
        activeWorkspace: activeWs,
        cascadeId: uiState.activeCascadeId || activeWs.activeCascadeId
      });

      if (uiState.activeTab === 'workspaces') {
        activeTabContent = renderWorkspacesTab(tabCtx);
      } else if (typeof tabRenderers[uiState.activeTab] === 'function') {
        activeTabContent = tabRenderers[uiState.activeTab](tabCtx);
      } else if (uiState.activeTab === 'tasks') {
        var tsMod = getTaskStoreModule();
        activeTabContent = tsMod && typeof tsMod.renderTasksTab === 'function' ? tsMod.renderTasksTab(tabCtx) : null;
      } else if (uiState.activeTab === 'git') {
        var dgMod = getDiffGitModule();
        activeTabContent = dgMod && typeof dgMod.renderGitTab === 'function' ? dgMod.renderGitTab(tabCtx) : null;
      }

      var rawWsName = activeWs.name ? String(activeWs.name).trim() : '';
      var showWsTag = Boolean(rawWsName && !isUuid(rawWsName));

      return h(
        'div',
        {
          role: isPage ? 'region' : 'dialog',
          'aria-label': t('Workbench', '工作台'),
          'aria-modal': isPage ? undefined : 'true',
          'data-testid': 'agy-pro-workbench',
          className: isPage ? 'agy-wb-page w-full h-full min-w-0 min-h-0 bg-background text-foreground flex flex-col' : 'agy-dialog w-full max-w-[720px] min-w-0 overflow-hidden bg-background text-foreground border border-border rounded-2xl shadow-lg flex flex-col max-h-[90vh]',
          // These dimensions must not depend on utilities absent from the shipped CSS.
          style: isPage ? { width: '100%', height: '100%', maxHeight: '100%', minHeight: 0,
            flex: '1 1 auto', display: 'flex', flexDirection: 'column', overflow: 'hidden' } : { width: 'min(720px, calc(100vw - 16px))', maxWidth: '100%',
            maxHeight: 'min(90vh, calc(100vh - 16px))', minHeight: 0,
            display: 'flex', flexDirection: 'column', overflow: 'hidden' }
        },
        h(
          'div',
          { className: 'shrink-0 px-3 py-2 border-b border-border flex flex-wrap items-center justify-between gap-2 min-w-0',
            style: isPage ? { flexShrink: 0, padding: '14px 20px' } : { flexShrink: 0 } },
          h('div', { className: 'flex flex-wrap items-center gap-2 min-w-0 flex-1',
            style: { flexWrap: 'wrap', minWidth: 0, maxWidth: '100%' } },
            deps.rx ? h(deps.rx, { name: 'folder_open', size: 16, className: 'shrink-0 text-muted-foreground' }) : null,
            h('span', { className: 'font-semibold truncate text-foreground', style: { fontSize: isPage ? '18px' : '14px' } }, t('Workbench', '工作台')),
            showWsTag
              ? h(ui.StatusBadge, { text: rawWsName, tone: 'neutral', 'data-testid': 'agy-wb-active-ws-pill' })
              : null,
            h(ui.StatusBadge, { text: pathInfo.label, tone: pathInfo.tone, 'data-testid': 'agy-wb-header-path-badge' })
          ),
          !isPage && h(ui.ActionButton, {
            variant: 'ghost',
            size: 'custom',
            className: 'agy-wb-btn text-muted-foreground hover:text-foreground shrink-0',
            style: { minHeight: '44px', minWidth: '44px' },
            'aria-label': t('Close Workbench', '關閉工作台'),
            'data-testid': 'agy-wb-close-btn',
            onClick: function () { close(); }
          }, deps.rx ? h(deps.rx, { name: 'close', size: 16 }) : t('Close', '關閉'))
        ),
        h(
          'div',
          { role: 'tablist', className: 'shrink-0 px-3 py-1.5 border-b border-border flex items-center gap-1.5 overflow-x-auto min-w-0',
            style: { flexShrink: 0 } },
          tabs.map(function (tab) {
            var active = uiState.activeTab === tab.id;
            return h(
              'button',
              {
                key: tab.id,
                type: 'button',
                role: 'tab',
                'aria-selected': active,
                'data-testid': 'agy-wb-tab-' + tab.id,
                onClick: function () { setTab(tab.id); },
                className: 'agy-wb-btn min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-medium border-none cursor-pointer shrink-0 transition-colors outline-none focus-visible:ring-1 focus-visible:ring-primary select-none ' + (active
                  ? 'bg-secondary text-foreground'
                  : 'bg-transparent text-muted-foreground hover:text-foreground'),
                style: { minHeight: '44px' }
              },
              tab.label
            );
          })
        ),
        h(
          'div',
          { 'data-testid': 'agy-wb-scroll-region', role: 'region',
            'aria-label': t('Workbench content', '工作台內容'), tabIndex: 0,
            className: 'flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden p-3',
            style: { flex: '1 1 auto', minHeight: 0, minWidth: 0,
              overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain',
              WebkitOverflowScrolling: 'touch' } },
          activeTabContent
        )
      );
    }

    function renderOverlay(deps) {
      deps = deps || {};
      var E = deps.E;
      var gz = deps.gz;
      if (!E || typeof E.createElement !== 'function') return null;

      var h = E.createElement;
      var useState = E.useState;
      var useEffect = E.useEffect;

      var bumpState = typeof useState === 'function' ? useState(0) : [0, function () {}];
      var setBump = bumpState[1];

      if (typeof useEffect === 'function') {
        useEffect(function () {
          var unsubWb = subscribe(function () { setBump(function (v) { return v + 1; }); });
          var wsStore = getWorkspaceStore();
          var tsStore = getTaskStoreModule();
          var dgStore = getDiffGitModule();
          var unsubWs = wsStore && wsStore.subscribe ? wsStore.subscribe(function () { setBump(function (v) { return v + 1; }); }) : null;
          var unsubTs = tsStore && tsStore.subscribe ? tsStore.subscribe(function () { setBump(function (v) { return v + 1; }); }) : null;
          var unsubDg = dgStore && dgStore.subscribe ? dgStore.subscribe(function () { setBump(function (v) { return v + 1; }); }) : null;
          return function () {
            unsubWb();
            if (unsubWs) unsubWs();
            if (unsubTs) unsubTs();
            if (unsubDg) unsubDg();
          };
        }, []);

        useEffect(function () {
          if (!uiState.isOpen) return;
          var wsStore = getWorkspaceStore();
          if (wsStore && typeof wsStore.refresh === 'function') {
            wsStore.refresh(deps);
          }
          var dgMod = getDiffGitModule();
          var activeWs = getActiveWorkspace(deps.workspaceStore);
          if (dgMod && typeof dgMod.probeWorkspace === 'function' && (activeWs.canonicalPath || activeWs.projectPath)) {
            dgMod.probeWorkspace(activeWs.canonicalPath || activeWs.projectPath, deps);
          }
        }, [uiState.isOpen, uiState.activeTab]);
      }

      if (!uiState.isOpen) return null;
      if (deps.presentation === 'page') return renderWorkbench(deps);

      var modalNode = h(
        'div',
        {
          'data-testid': 'agy-pro-workbench-backdrop',
          onClick: function (ev) {
            if (ev && ev.target === ev.currentTarget) close();
          },
          style: {
            position: 'fixed',
            inset: 0,
            zIndex: 4950,
            backgroundColor: 'rgba(0, 0, 0, 0.62)'
          },
          className: 'flex items-center justify-center p-2'
        },
        h('div', {
          onClick: function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); },
          className: 'w-full max-w-[720px] min-w-0 flex justify-center'
        }, renderWorkbench(deps))
      );

      if (gz && typeof gz.createPortal === 'function' && typeof document !== 'undefined' && document.body) {
        return gz.createPortal(modalNode, document.body);
      }
      return modalNode;
    }

    return {
      open: open,
      close: close,
      setTab: setTab,
      isOpen: function () { return uiState.isOpen; },
      getState: function () { return Object.assign({}, uiState); },
      getActiveWorkspace: getActiveWorkspace,
      subscribe: subscribe,
      registerTab: registerTab,
      renderWorkbench: renderWorkbench,
      renderOverlay: renderOverlay,
      renderPage: function (deps) { return renderOverlay(Object.assign({}, deps, { presentation: 'page' })); }
    };
  }

  var controller = createWorkbenchController();

  // Auto-register Tasks and Git tabs if those modules already initialized before pro_workbench.js
  var tsMod = getTaskStoreModule();
  if (tsMod && typeof tsMod.renderTasksTab === 'function') {
    controller.registerTab('tasks', tsMod.renderTasksTab);
  }
  var dgMod = getDiffGitModule();
  if (dgMod && typeof dgMod.renderGitTab === 'function') {
    controller.registerTab('git', dgMod.renderGitTab);
  }

  var api = {
    open: controller.open,
    close: controller.close,
    setTab: controller.setTab,
    isOpen: controller.isOpen,
    getState: controller.getState,
    getActiveWorkspace: controller.getActiveWorkspace,
    subscribe: controller.subscribe,
    registerTab: controller.registerTab,
    renderWorkbench: controller.renderWorkbench,
    renderOverlay: controller.renderOverlay,
    renderPage: controller.renderPage,
    createWorkbenchController: createWorkbenchController
  };

  root.__agyProWorkbench = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
}
__agyInitProWorkbench();

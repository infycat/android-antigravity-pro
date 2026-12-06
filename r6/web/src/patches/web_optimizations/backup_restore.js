/**
 * patches/web_optimizations/backup_restore.js
 *
 * Granular Selective Backup & Restore UI (Prompts, Settings, Usage Index, Projects)
 * using shared SettingsUI flat-compact components, strict OAuth secret exclusion,
 * pre-flight dry-run preview (checksum/space/schema/collisions/unknown prompt families),
 * and Merge vs Replace-selected-categories restore mode.
 *
 * Exports window.__agyBackupRestore and module.exports.
 */
function __agyInitBackupRestore() {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});

  var CATEGORIES = [
    {
      id: 'prompts',
      labelEn: 'Prompts',
      labelZh: '系統提示詞',
      descEn: 'System prompt rules & version history',
      descZh: '系統提示詞規則與版本歷史'
    },
    {
      id: 'settings',
      labelEn: 'Settings',
      labelZh: '應用設定',
      descEn: 'Theme, desktop mode, language, auto-compact, AGENTS.md (accounts untouched)',
      descZh: '主題、桌面模式、語言、自動壓縮與 AGENTS.md（不動帳戶）'
    },
    {
      id: 'usage_index',
      labelEn: 'Usage Index',
      labelZh: '本機用量索引',
      descEn: 'Indexed usage events, cursors & diagnostics',
      descZh: '本機用量事件、增量游標與診斷計數'
    },
    {
      id: 'projects',
      labelEn: 'Projects',
      labelZh: '專案設定',
      descEn: 'Project configuration files (.gemini/config/projects)',
      descZh: '專案配置檔（嚴格排除 OAuth 憑證）'
    }
  ];

  var ALLOWED_WEB_PREFS = [
    'ag_ui_lang',
    'ag_desktop_mode',
    'agy_auto_compact',
    'agy.workflows.deprecation_banner_dismissed'
  ];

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

  function getUsageRepositoryModule() {
    if (root.__agyUsageRepository) return root.__agyUsageRepository;
    if (typeof require === 'function') {
      try { return require('./usage_repository.js'); } catch (_) {}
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

  function callNative(method, payload) {
    var hasPayload = arguments.length > 1 && payload !== undefined;
    return new Promise(function (resolve) {
      try {
        var br = getNativeBridge();
        var tk = typeof root.__AG_NATIVE_BRIDGE_TOKEN__ === 'string' ? root.__AG_NATIVE_BRIDGE_TOKEN__ : '';
        var am = String(method || '');
        if (am && am.slice(-5) !== 'Async') am = am + 'Async';
        if (!br || typeof br[am] !== 'function') {
          resolve({ ok: false, unavailable: true, error: t('Native backup bridge unavailable', '原生備份橋接尚未就緒') });
          return;
        }
        ensureEnvCbDispatcher();
        var reqId = 'backup_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
        var settled = false;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          if (root.__agyEnvCbs && root.__agyEnvCbs[reqId]) delete root.__agyEnvCbs[reqId];
          resolve({ ok: false, timeout: true, error: t('Request timed out', '請求逾時') });
        }, 45000);
        root.__agyEnvCbs[reqId] = function (res) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(res || { ok: false, error: 'Empty response' });
        };
        if (hasPayload) {
          br[am](tk, typeof payload === 'string' ? payload : JSON.stringify(payload), reqId);
        } else {
          br[am](tk, reqId);
        }
      } catch (ex) {
        resolve({ ok: false, error: String(ex && ex.message ? ex.message : ex) });
      }
    });
  }

  function formatBytes(n) {
    var v = Number(n) || 0;
    if (v >= 1024 * 1024) return (v / (1024 * 1024)).toFixed(1) + ' MB';
    if (v >= 1024) return (v / 1024).toFixed(1) + ' KB';
    return v + ' B';
  }

  async function gatherClientState(opts) {
    opts = opts || {};
    var storage = opts.localStorage !== undefined ? opts.localStorage : (typeof localStorage !== 'undefined' ? localStorage : null);
    var webPrefs = {};
    if (storage && typeof storage.getItem === 'function') {
      ALLOWED_WEB_PREFS.forEach(function (k) {
        try {
          var v = storage.getItem(k);
          if (v !== null && v !== undefined) webPrefs[k] = String(v);
        } catch (_) {}
      });
    }

    var usageIndex = null;
    try {
      var ua = root.__agyUsageAnalytics;
      var activeRepo = ua && typeof ua.getRepository === 'function' ? ua.getRepository() : null;
      if (activeRepo && typeof activeRepo.exportBackupPayload === 'function') {
        var exp = await activeRepo.exportBackupPayload();
        if (exp && exp.ok) {
          usageIndex = {
            schemaVersion: exp.schemaVersion || 2,
            source: exp.source || activeRepo.driverName || 'repository',
            events: exp.events || [],
            cursors: exp.cursors || [],
            meta: exp.meta || {}
          };
        }
      } else {
        var repoMod = getUsageRepositoryModule();
        if (repoMod && typeof repoMod.createRepository === 'function' && storage && typeof storage.getItem === 'function') {
          var rawLegacy = storage.getItem(repoMod.LEGACY_KEY);
          if (rawLegacy) {
            var parsedLegacy = JSON.parse(rawLegacy);
            if (parsedLegacy && parsedLegacy.version === 1 && parsedLegacy.events && typeof parsedLegacy.events === 'object') {
              var evs = Object.values(parsedLegacy.events).map(function (e) {
                return repoMod.toCanonicalEvent(e, { accountScope: 'device_cross_account', accountId: null });
              }).filter(Boolean);
              usageIndex = { schemaVersion: 2, source: 'localStorage', events: evs, cursors: [], meta: {} };
            }
          }
        } else if (ua && typeof ua.snapshot === 'function') {
          var snap = ua.snapshot();
          usageIndex = {
            schemaVersion: 2,
            source: 'snapshot',
            events: Object.values(snap.events || {}),
            cursors: Object.values(snap.cursors || {}),
            meta: { diagnostics: snap.diagnostics || null }
          };
        }
      }
    } catch (_) {}

    return {
      webPrefs: webPrefs,
      usageIndex: usageIndex
    };
  }

  async function applyClientState(res, opts) {
    opts = opts || {};
    if (!res || typeof res !== 'object') return { appliedPrefs: 0, appliedUsage: false };
    var storage = opts.localStorage !== undefined ? opts.localStorage : (typeof localStorage !== 'undefined' ? localStorage : null);
    var appliedPrefs = 0;
    var appliedUsage = false;
    var restoredPrefs = res.webPrefs || res.restoredWebPrefs || (res.settings && res.settings.webPrefs) || null;
    if (restoredPrefs && typeof restoredPrefs === 'object' && storage && typeof storage.setItem === 'function') {
      var langChanged = false;
      ALLOWED_WEB_PREFS.forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(restoredPrefs, k) && restoredPrefs[k] !== null && restoredPrefs[k] !== undefined) {
          try {
            var prev = storage.getItem(k);
            var next = String(restoredPrefs[k]);
            storage.setItem(k, next);
            appliedPrefs += 1;
            if (k === 'ag_ui_lang' && prev !== next) langChanged = true;
          } catch (_) {}
        }
      });
      if (langChanged) {
        try {
          if (root.__agI18n && typeof root.__agI18n.setLang === 'function') {
            root.__agI18n.setLang(storage.getItem('ag_ui_lang'));
          } else if (typeof root.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            root.dispatchEvent(new CustomEvent('ag-i18n-change'));
          }
        } catch (_) {}
      }
    }

    var restoredUsage = (res.restoredUsageIndex && typeof res.restoredUsageIndex === 'object')
      ? res.restoredUsageIndex
      : (res.usageIndex && typeof res.usageIndex === 'object' ? res.usageIndex : null);
    var usageCatRestored =
      res.restoredUsageIndex === true ||
      (Array.isArray(res.restoredCategories) && res.restoredCategories.indexOf('usage_index') >= 0) ||
      (Array.isArray(res.appliedCategories) && res.appliedCategories.indexOf('usage_index') >= 0);

    var ua = root.__agyUsageAnalytics;
    var activeRepo = ua && typeof ua.getRepository === 'function' ? ua.getRepository() : null;

    if (restoredUsage) {
      var mode = res.mode === 'replace' ? 'replace' : 'merge';
      if (activeRepo && typeof activeRepo.commitBackupPayload === 'function') {
        var cRes = await activeRepo.commitBackupPayload(restoredUsage, mode);
        appliedUsage = !!(cRes && cRes.ok);
        if (appliedUsage) {
          if (ua && typeof ua.reload === 'function') {
            await ua.reload({ replace: true });
          } else if (ua && typeof ua.hydrateFromRepository === 'function') {
            await ua.hydrateFromRepository({ replace: true });
          } else if (ua && typeof ua.ensureRepositoryReady === 'function') {
            await ua.ensureRepositoryReady();
          }
        }
      } else if (storage && typeof storage.setItem === 'function') {
        var repoMod = getUsageRepositoryModule();
        var memRepo = repoMod ? repoMod.createRepository({ driver: repoMod.createMemoryDriver() }) : null;
        if (memRepo) {
          var mRes = await memRepo.commitBackupPayload(restoredUsage, mode);
          if (mRes && mRes.ok) {
            var evMap = {};
            Object.values(memRepo.getEvents()).forEach(function (e) {
              var proj = repoMod.toSnapshotEvent(e);
              if (proj) evMap[proj.id] = proj;
            });
            storage.setItem(repoMod.LEGACY_KEY, JSON.stringify({ version: 1, events: evMap }));
            appliedUsage = true;
          }
        }
      }
    } else if (usageCatRestored) {
      if (ua && typeof ua.reload === 'function') {
        var reloadRes = await ua.reload({ replace: true });
        appliedUsage = !!(reloadRes && reloadRes.ok);
      } else if (ua && typeof ua.hydrateFromRepository === 'function') {
        var hydRes = await ua.hydrateFromRepository({ replace: true });
        appliedUsage = !!(hydRes && hydRes.ok);
      } else if (activeRepo && typeof activeRepo.load === 'function') {
        var loadRes = await activeRepo.load();
        appliedUsage = !!(loadRes && loadRes.ok);
      }
    }
    return { appliedPrefs: appliedPrefs, appliedUsage: appliedUsage };
  }

  function normalizePreflightResult(res) {
    if (!res || typeof res !== 'object') {
      return {
        ok: false,
        canCommit: false,
        errorCode: 'invalid_response',
        blockingErrors: [t('Invalid pre-flight response', '預檢回應無效')],
        checksumOk: false,
        spaceOk: false,
        accountsUntouched: true,
        unknownFamilies: [],
        categories: {}
      };
    }
    var blockingErrors = [];
    if (Array.isArray(res.blockingErrors)) {
      res.blockingErrors.forEach(function (e) { if (e) blockingErrors.push(String(e)); });
    }
    if (Array.isArray(res.errors)) {
      res.errors.forEach(function (e) { if (e) blockingErrors.push(String(e)); });
    }
    if (res.error && blockingErrors.indexOf(String(res.error)) < 0) {
      blockingErrors.push(String(res.error));
    }
    if (res.errorCode && blockingErrors.length === 0) {
      blockingErrors.push(String(res.errorCode));
    }

    var cats = res.categories && typeof res.categories === 'object' && !Array.isArray(res.categories)
      ? res.categories
      : (res.preview && typeof res.preview === 'object' ? res.preview : {});
    var promptsInfo = cats.prompts || res.promptsPreview || {};
    var unknownFamilies = [];
    var needsManualFromConds = false;
    if (Array.isArray(promptsInfo.unknownFamilies)) {
      unknownFamilies = unknownFamilies.concat(promptsInfo.unknownFamilies);
    }
    if (Array.isArray(promptsInfo.unknownModels)) {
      unknownFamilies = unknownFamilies.concat(promptsInfo.unknownModels);
    }
    if (Array.isArray(promptsInfo.unknownConditions)) {
      promptsInfo.unknownConditions.forEach(function (cond) {
        if (!cond || typeof cond !== 'object') return;
        if (cond.needsManualReselection) needsManualFromConds = true;
        if (Array.isArray(cond.unknownFamilies)) {
          unknownFamilies = unknownFamilies.concat(cond.unknownFamilies);
        }
        if (Array.isArray(cond.unknownModels)) {
          unknownFamilies = unknownFamilies.concat(cond.unknownModels);
        }
      });
    }
    if (Array.isArray(res.unknownPromptFamilies)) {
      unknownFamilies = unknownFamilies.concat(res.unknownPromptFamilies);
    }
    unknownFamilies = Array.from(new Set(unknownFamilies.map(String).filter(Boolean)));

    var checksumOk = res.checksumOk !== false && res.errorCode !== 'ERR_CORRUPT_CHECKSUM';
    var spaceCheckObj = res.spaceCheck && typeof res.spaceCheck === 'object' ? res.spaceCheck : null;
    var spaceOk = (spaceCheckObj ? !!spaceCheckObj.ok : (res.spaceOk !== false)) && res.errorCode !== 'ERR_LOW_SPACE';
    var availableBytes = spaceCheckObj && spaceCheckObj.availableBytes !== undefined ? spaceCheckObj.availableBytes : res.availableBytes;
    var requiredBytes = spaceCheckObj && spaceCheckObj.requiredBytes !== undefined ? spaceCheckObj.requiredBytes : res.requiredBytes;
    var valid = res.ok !== false && res.valid !== false && checksumOk && spaceOk && blockingErrors.length === 0;
    var canCommit = valid && res.canCommit !== false;

    return {
      ok: !!res.ok && valid,
      canCommit: !!canCommit,
      errorCode: String(res.errorCode || ''),
      blockingErrors: blockingErrors,
      checksumOk: checksumOk,
      spaceOk: spaceOk,
      schemaVersion: res.schemaVersion,
      availableBytes: availableBytes,
      requiredBytes: requiredBytes,
      preflightToken: res.preflightToken || '',
      accountsUntouched: res.accountsUntouched !== false,
      unknownFamilies: unknownFamilies,
      needsManualReselection: !!(promptsInfo.needsManualReselection || needsManualFromConds || unknownFamilies.length > 0),
      categories: cats
    };
  }

  function arrayBufferToBase64(buf) {
    var bytes = new Uint8Array(buf);
    if (typeof btoa === 'function') {
      var bin = '';
      var chunk = 0x8000;
      for (var i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(bin);
    }
    if (typeof Buffer === 'function') {
      return Buffer.from(bytes).toString('base64');
    }
    return '';
  }

  function buildComponent(E) {
    var h = E.createElement;
    return function BackupRestoreSection(props) {
      var suiMod = getSettingsUIModule();
      if (!suiMod || typeof suiMod.createSettingsUI !== 'function') return null;
      var ui = suiMod.createSettingsUI({
        E: E,
        bV: props.bV,
        $U: props.$U,
        aV: props.aV,
        dV: props.dV,
        lJ: props.lJ,
        IV: props.Select || props.IV,
        rx: props.rx
      });

      var selectedState = E.useState({ prompts: true, settings: true, usage_index: true, projects: true });
      var selectedCats = selectedState[0], setSelectedCats = selectedState[1];

      var modeState = E.useState('merge');
      var mode = modeState[0], setMode = modeState[1];

      var filesState = E.useState([]);
      var backupFiles = filesState[0], setBackupFiles = filesState[1];

      var pickedFileState = E.useState('');
      var pickedFile = pickedFileState[0], setPickedFile = pickedFileState[1];

      var uploadedZipState = E.useState(null);
      var uploadedZip = uploadedZipState[0], setUploadedZip = uploadedZipState[1];

      var preflightState = E.useState(null);
      var preflight = preflightState[0], setPreflight = preflightState[1];

      var busyState = E.useState(false);
      var busy = busyState[0], setBusy = busyState[1];

      var statusState = E.useState(null);
      var status = statusState[0], setStatus = statusState[1];

      var exportInfoState = E.useState(null);
      var exportInfo = exportInfoState[0], setExportInfo = exportInfoState[1];

      var langState = E.useState(0);
      var bumpLang = langState[1];

      function normalizeBackupList(res) {
        var raw = res && res.ok
          ? (Array.isArray(res.backups) ? res.backups : (Array.isArray(res.files) ? res.files : null))
          : null;
        if (!raw) return null;
        return raw.map(function (item) {
          if (!item || typeof item !== 'object') return null;
          var name = String(item.fileName || item.name || item.path || '').trim();
          if (!name) return null;
          return Object.assign({}, item, { fileName: name });
        }).filter(Boolean);
      }

      var aliveRef = E.useRef(true);
      E.useEffect(function () {
        aliveRef.current = true;
        var onLang = function () { bumpLang(function (v) { return v + 1; }); };
        if (typeof root.addEventListener === 'function') root.addEventListener('ag-i18n-change', onLang);
        callNative('listBackupFiles').then(function (res) {
          if (!aliveRef.current) return;
          var list = normalizeBackupList(res);
          if (!list) return;
          setBackupFiles(list);
          if (list.length) {
            setPickedFile(function (cur) { return cur || list[0].fileName; });
          }
        });
        return function () {
          aliveRef.current = false;
          if (typeof root.removeEventListener === 'function') root.removeEventListener('ag-i18n-change', onLang);
        };
      }, []);

      var activeCategories = CATEGORIES.map(function (c) { return c.id; }).filter(function (id) { return !!selectedCats[id]; });

      function toggleCategory(id, val) {
        setSelectedCats(function (prev) {
          var next = Object.assign({}, prev);
          next[id] = !!val;
          return next;
        });
        setPreflight(null);
      }

      function refreshFiles() {
        return callNative('listBackupFiles').then(function (res) {
          if (!aliveRef.current) return res;
          var list = normalizeBackupList(res);
          if (list) {
            setBackupFiles(list);
            if (list.length) {
              setPickedFile(function (cur) { return cur || list[0].fileName; });
            }
          }
          return res;
        });
      }

      async function handleCreateBackup() {
        if (!activeCategories.length || busy) return;
        setBusy(true);
        setStatus(null);
        try {
          var clientState = await gatherClientState();
          var res = await callNative('exportBackup', {
            categories: activeCategories,
            webSettings: selectedCats.settings ? clientState.webPrefs : undefined,
            usageIndex: selectedCats.usage_index ? clientState.usageIndex : undefined
          });
          if (!aliveRef.current) return;
          if (res && res.ok) {
            setExportInfo(res);
            if (res.fileName) setPickedFile(res.fileName);
            setStatus({
              tone: 'green',
              text: t('Selective backup created: ', '已建立分項備份：') + (res.fileName || 'backup.zip') + (res.sha256 ? (' · SHA-256 ' + String(res.sha256).slice(0, 12)) : '')
            });
            refreshFiles();
          } else {
            setStatus({ tone: 'red', text: (res && res.error) || t('Failed to create backup', '建立備份失敗') });
          }
        } finally {
          if (aliveRef.current) setBusy(false);
        }
      }

      function handleFilePicked(ev) {
        var file = ev && ev.target && ev.target.files && ev.target.files[0];
        if (!file) return;
        setPreflight(null);
        setStatus(null);
        if (typeof file.arrayBuffer === 'function') {
          file.arrayBuffer().then(function (buf) {
            if (!aliveRef.current) return;
            setUploadedZip({ fileName: file.name, zipBase64: arrayBufferToBase64(buf) });
          });
        }
      }

      async function handlePreflight() {
        if (!activeCategories.length || busy) return;
        var targetName = uploadedZip ? uploadedZip.fileName : pickedFile;
        if (!targetName && !(uploadedZip && (uploadedZip.zipBase64 || uploadedZip.base64Zip))) {
          setStatus({ tone: 'orange', text: t('Select or upload a backup ZIP file first.', '請先選擇或載入備份 ZIP 檔案。') });
          return;
        }
        setBusy(true);
        setStatus(null);
        try {
          var payload = {
            categories: activeCategories,
            mode: mode
          };
          if (uploadedZip && (uploadedZip.zipBase64 || uploadedZip.base64Zip)) {
            payload.fileName = uploadedZip.fileName;
            payload.zipBase64 = uploadedZip.zipBase64 || uploadedZip.base64Zip;
          } else {
            payload.fileName = pickedFile;
          }
          var res = await callNative('preflightBackupImport', payload);
          if (!aliveRef.current) return;
          var normalized = normalizePreflightResult(res);
          setPreflight(normalized);
          if (!normalized.canCommit) {
            setStatus({ tone: 'red', text: normalized.blockingErrors[0] || t('Pre-flight check blocked restore.', '預檢發現錯誤，已阻擋還原。') });
          } else {
            setStatus({ tone: 'green', text: t('Pre-flight check passed. Review summary below and confirm to restore.', '預檢通過，請確認下方差異摘要後點擊確認還原。') });
          }
        } finally {
          if (aliveRef.current) setBusy(false);
        }
      }

      async function handleCommitRestore() {
        if (!preflight || !preflight.canCommit || busy) return;
        setBusy(true);
        setStatus(null);
        try {
          var payload = {
            categories: activeCategories,
            mode: mode,
            preflightToken: preflight.preflightToken || undefined
          };
          if (uploadedZip && (uploadedZip.zipBase64 || uploadedZip.base64Zip)) {
            payload.fileName = uploadedZip.fileName;
            payload.zipBase64 = uploadedZip.zipBase64 || uploadedZip.base64Zip;
          } else {
            payload.fileName = pickedFile;
          }
          var res = await callNative('commitBackupImport', payload);
          if (!aliveRef.current) return;
          if (res && res.ok) {
            var applied = await applyClientState(res);
            setPreflight(null);
            setStatus({
              tone: 'green',
              text: t('Selective restore completed (accounts preserved).', '分項還原已完成（已完整保留現有帳戶）。') +
                (applied.appliedPrefs ? (' · prefs:' + applied.appliedPrefs) : '')
            });
          } else {
            setStatus({ tone: 'red', text: formatRestoreFailure(res) });
          }
        } finally {
          if (aliveRef.current) setBusy(false);
        }
      }

      var fileOptions = backupFiles.map(function (f) {
        var name = f.fileName || f.name || f.path || '';
        return { value: name, label: name + (f.bytes ? (' (' + formatBytes(f.bytes) + ')') : '') };
      });
      if (!fileOptions.length) {
        fileOptions.push({ value: '', label: t('No saved backups found', '尚無已儲存的備份') });
      }

      var categoryPreviewEntries = preflight ? Object.entries(preflight.categories || {}) : [];

      return h(
        ui.DetailSection,
        {
          'data-testid': 'agy-backup-restore-section',
          title: t('Selective Backup & Restore', '分項備份與還原'),
          subtitle: t('Export or restore Prompts, Settings, Usage Index, and Projects with pre-flight verification.', '分項匯出或還原系統提示詞、設定、用量索引與專案，具備預檢與不覆寫帳戶保護。'),
          collapsible: props.collapsible !== undefined ? !!props.collapsible : true,
          defaultCollapsed: props.defaultCollapsed !== undefined ? !!props.defaultCollapsed : true,
          forceExpanded: props.forceExpanded,
          className: 'min-w-0 max-w-full overflow-hidden'
        },
        h(
          ui.CardContainer,
          { 'data-testid': 'agy-backup-restore-card', className: 'min-w-0 max-w-full overflow-hidden' },
          h(ui.SettingsRow, {
            'data-testid': 'agy-backup-scope-row',
            label: t('Credential Protection Boundary', '憑證隔離保護邊界'),
            description: t('OAuth tokens and AccountVault secrets are strictly excluded from selective backups.', '分項備份嚴格排除 OAuth 權杖與帳戶保險庫憑證，還原時絕不異動現有帳戶。'),
            rightElement: h(ui.StatusBadge, {
              'data-testid': 'agy-backup-secrets-excluded-badge',
              text: t('OAuth secrets excluded', '已排除 OAuth 憑證'),
              tone: 'green'
            })
          }),
          CATEGORIES.map(function (cat) {
            return h(ui.ToggleRow, {
              key: cat.id,
              'data-testid': 'agy-backup-cat-' + cat.id,
              rowTestId: 'agy-backup-cat-row-' + cat.id,
              label: t(cat.labelEn, cat.labelZh),
              description: t(cat.descEn, cat.descZh),
              checked: !!selectedCats[cat.id],
              disabled: busy,
              onCheckedChange: function (v) { toggleCategory(cat.id, v); }
            });
          }),
          h(ui.SettingsRow, {
            'data-testid': 'agy-backup-mode-row',
            label: t('Restore Mode', '還原模式'),
            description: mode === 'replace'
              ? t('Replace ONLY the selected categories above; existing accounts stay untouched.', '僅覆蓋上方勾選的分項；既有帳戶資料維持不變。')
              : t('Merge incoming items with existing data and detect collisions.', '合併匯入項目與現有資料，並在預檢列出衝突。'),
            extraContent: h('div', { className: 'flex flex-wrap gap-2 pt-1.5 min-w-0' },
              h(ui.ActionButton, {
                'data-testid': 'agy-backup-mode-merge',
                variant: mode === 'merge' ? 'primary' : 'secondary',
                disabled: busy,
                'aria-pressed': mode === 'merge',
                onClick: function () { setMode('merge'); setPreflight(null); }
              }, t('Merge', '合併 (Merge)')),
              h(ui.ActionButton, {
                'data-testid': 'agy-backup-mode-replace',
                variant: mode === 'replace' ? 'primary' : 'secondary',
                disabled: busy,
                'aria-pressed': mode === 'replace',
                onClick: function () { setMode('replace'); setPreflight(null); }
              }, t('Replace Selected', '取代所選分項'))
            )
          }),
          h(ui.SettingsRow, {
            'data-testid': 'agy-backup-actions-row',
            label: t('Create & Select Archive', '建立與選擇備份檔'),
            description: uploadedZip
              ? (t('Loaded external ZIP: ', '已載入外部 ZIP：') + uploadedZip.fileName)
              : t('Create a verified backup ZIP or pick an archive to pre-flight.', '建立已校驗的備份 ZIP，或選擇既有備份進行還原前預檢。'),
            extraContent: h('div', { className: 'flex flex-col gap-2 pt-1.5 min-w-0 max-w-full' },
              h('div', { className: 'flex flex-wrap gap-2 min-w-0' },
                h(ui.ActionButton, {
                  'data-testid': 'agy-backup-export-btn',
                  variant: 'primary',
                  disabled: busy || activeCategories.length === 0,
                  onClick: handleCreateBackup
                }, t('Export Selected Backup', '匯出所選備份')),
                h(ui.ActionButton, {
                  'data-testid': 'agy-backup-refresh-files-btn',
                  variant: 'secondary',
                  disabled: busy,
                  onClick: refreshFiles
                }, t('Refresh List', '重新整理清單'))
              ),
              h('div', { className: 'flex flex-wrap items-center gap-2 min-w-0 max-w-full' },
                h('div', { className: 'flex-1 min-w-[160px] max-w-full' },
                  h(ui.SettingsSelect, {
                    'data-testid': 'agy-backup-file-select',
                    value: pickedFile,
                    options: fileOptions,
                    disabled: busy,
                    onSelect: function (opt, val) {
                      setPickedFile(val || '');
                      setUploadedZip(null);
                      setPreflight(null);
                    }
                  })
                ),
                h('label', {
                  className: 'inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-lg border border-border bg-secondary text-secondary-foreground text-xs font-medium cursor-pointer shrink-0',
                  style: { minHeight: '44px' }
                },
                  t('Choose .zip', '選擇 .zip'),
                  h('input', {
                    type: 'file',
                    accept: '.zip,application/zip',
                    'data-testid': 'agy-backup-file-input',
                    disabled: busy,
                    onChange: handleFilePicked,
                    style: { display: 'none' }
                  })
                )
              ),
              h('div', { className: 'flex flex-wrap gap-2 min-w-0' },
                h(ui.ActionButton, {
                  'data-testid': 'agy-backup-preflight-btn',
                  variant: 'secondary',
                  disabled: busy || activeCategories.length === 0 || (!pickedFile && !uploadedZip),
                  onClick: handlePreflight
                }, t('Pre-flight Check', '預檢乾跑 (Dry-Run)')),
                h(ui.ActionButton, {
                  'data-testid': 'agy-backup-commit-btn',
                  variant: 'primary',
                  disabled: busy || !preflight || !preflight.canCommit,
                  onClick: handleCommitRestore
                }, t('Confirm Restore', '確認還原'))
              )
            )
          }),
          exportInfo && exportInfo.ok && h('div', {
            'data-testid': 'agy-backup-export-result',
            className: 'px-3 py-2 text-xs text-muted-foreground break-words bg-secondary/30'
          },
            t('Archive: ', '備份檔：') + (exportInfo.fileName || '') +
            (exportInfo.sha256 ? (' · SHA-256: ' + exportInfo.sha256) : '')
          ),
          status && h('div', {
            role: status.tone === 'red' ? 'alert' : 'status',
            'data-testid': 'agy-backup-status',
            className: 'px-3 py-2 text-xs break-words ' + (status.tone === 'red' ? 'agy-banner-error' : (status.tone === 'green' ? 'agy-banner-green' : 'agy-banner-warning'))
          }, status.text),
          preflight && h('div', {
            'data-testid': 'agy-backup-preflight-preview',
            className: 'p-3 flex flex-col gap-2 text-xs min-w-0 max-w-full overflow-hidden bg-secondary/20'
          },
            h('div', { className: 'flex flex-wrap items-center justify-between gap-2' },
              h('strong', { className: 'text-foreground' }, t('Pre-flight Preview', '預檢差異摘要')),
              h(ui.StatusBadge, {
                'data-testid': 'agy-backup-preflight-badge',
                text: preflight.canCommit ? t('Ready to restore', '可安全還原') : t('Blocked', '已阻擋'),
                tone: preflight.canCommit ? 'green' : 'red'
              })
            ),
            h('div', { className: 'flex flex-wrap gap-2' },
              h(ui.StatusBadge, { text: preflight.checksumOk ? t('Checksum OK', '雜湊校驗通過') : t('Checksum Failed', '雜湊校驗失敗'), tone: preflight.checksumOk ? 'green' : 'red' }),
              h(ui.StatusBadge, { text: preflight.spaceOk ? t('Space OK', '空間足夠') : t('Low Space', '空間不足'), tone: preflight.spaceOk ? 'green' : 'red' }),
              h(ui.StatusBadge, { text: t('Accounts untouched', '不異動帳戶'), tone: 'green' })
            ),
            preflight.blockingErrors.length > 0 && h('div', {
              role: 'alert',
              'data-testid': 'agy-backup-preflight-error',
              className: 'p-2 rounded-lg agy-banner-error break-words'
            }, preflight.blockingErrors.join(' · ')),
            preflight.needsManualReselection && h('div', {
              'data-testid': 'agy-backup-unknown-families-warning',
              className: 'p-2 rounded-lg agy-banner-warning break-words'
            },
              t('Unknown prompt model families preserved raw (manual re-selection recommended after restore): ', '發現未知提示詞模型族群（已原樣保留，建議還原後手動重新指定）：') +
              preflight.unknownFamilies.join(', ')
            ),
            categoryPreviewEntries.length > 0 && h('div', { className: 'flex flex-col gap-1 text-muted-foreground min-w-0' },
              categoryPreviewEntries.map(function (pair) {
                var catName = pair[0], info = pair[1] || {};
                var parts = [];
                if (info.incomingCount !== undefined) parts.push(t('incoming ', '匯入 ') + info.incomingCount);
                if (info.newCount !== undefined) parts.push(t('new ', '新增 ') + info.newCount);
                if (info.collisionCount !== undefined || info.collisions !== undefined) {
                  var cc = info.collisionCount !== undefined ? info.collisionCount : (Array.isArray(info.collisions) ? info.collisions.length : info.collisions);
                  parts.push(t('collisions ', '碰撞 ') + cc);
                }
                if (info.conflictCount !== undefined || (Array.isArray(info.conflicts) && info.conflicts.length)) {
                  var cfc = info.conflictCount !== undefined ? info.conflictCount : info.conflicts.length;
                  parts.push(t('conflicts ', '衝突 ') + cfc);
                }
                return h('div', { key: catName, className: 'break-words' }, catName + ': ' + (parts.join(' · ') || 'OK'));
              })
            )
          )
        )
      );
    };
  }

  function formatRestoreFailure(res) {
    var message;
    if (res && res.rollbackRetained === true) {
      message = t('Restore failed and automatic rollback did not complete. Recovery data was retained.', '還原失敗，自動回復未完成；已保留恢復資料。');
    } else if (res && res.preservedOriginal === true) {
      message = t('Restore failed; original data was preserved.', '還原失敗，原始資料已保留。');
    } else {
      message = t('Restore failed; the original state has not been fully verified.', '還原失敗，尚未確認原始狀態已完整恢復。');
    }
    return message + (res && res.error ? (' ' + res.error) : '');
  }

  var cachedE = null;
  var CachedComponent = null;

  function render(opts) {
    if (!opts || !opts.E || typeof opts.E.createElement !== 'function') return null;
    if (cachedE !== opts.E || !CachedComponent) {
      cachedE = opts.E;
      CachedComponent = buildComponent(opts.E);
    }
    return opts.E.createElement(CachedComponent, opts);
  }

  var api = {
    CATEGORIES: CATEGORIES.slice(),
    ALLOWED_WEB_PREFS: ALLOWED_WEB_PREFS.slice(),
    render: render,
    callNative: callNative,
    gatherClientState: gatherClientState,
    applyClientState: applyClientState,
    formatRestoreFailure: formatRestoreFailure,
    normalizePreflightResult: normalizePreflightResult
  };

  root.__agyBackupRestore = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
}
__agyInitBackupRestore();

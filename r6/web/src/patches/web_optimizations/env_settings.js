/**
 * patches/web_optimizations/env_settings.js
 *
 * Permissions & Built-in Bionic Environment Settings panel.
 * Supports all 6 RootStatusPolicy states (authorized, adb_only, detected,
 * pending, denied, unavailable), appRootAuthorized vs deviceRootDetected
 * separation, environmentArchitecture / environmentAssetRoot, truthful
 * environmentInstall progress, pkg selftest, and 8-tool version/install UI.
 * Uses WebView 110-safe semantic badges/banners via SettingsUI.
 *
 * Exports window.__agyEnvSettings = { render, mapRootStatus, mapInstallState, callNativeAsync }
 * and module.exports.
 */
function __agyInitEnvSettings() {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});

  function t(en, zhHant) {
    try {
      var i18n = typeof window !== 'undefined' ? window.__agI18n : root.__agI18n;
      if (i18n && typeof i18n.t === 'function') {
        return i18n.t(en, zhHant);
      }
    } catch (_) {}
    return en;
  }

  function getSettingsUIModule() {
    if (typeof window !== 'undefined' && window.__agySettingsUI) return window.__agySettingsUI;
    if (root.__agySettingsUI) return root.__agySettingsUI;
    if (typeof require === 'function') {
      try { return require('./settings_ui.js'); } catch (_) {}
    }
    return null;
  }

  function callNativeJson(m, arg) {
    try {
      var br = typeof window !== 'undefined' ? window.Android : null;
      var tk = typeof window !== 'undefined' ? window.__AG_NATIVE_BRIDGE_TOKEN__ : null;
      if (!br || typeof br[m] !== 'function') return null;
      var raw = arguments.length > 1 ? br[m](tk, arg) : br[m](tk);
      return raw ? JSON.parse(raw) : null;
    } catch (ex) {
      return { error: String(ex) };
    }
  }

  function callNativeAsync(m, arg) {
    var hasArg = arguments.length > 1;
    return new Promise(function (resolve) {
      try {
        var br = typeof window !== 'undefined' ? window.Android : null;
        var tk = typeof window !== 'undefined' ? window.__AG_NATIVE_BRIDGE_TOKEN__ : null;
        if (!br) return resolve(null);
        var am = m + 'Async';
        if (typeof br[am] === 'function') {
          window.__agyEnvCbs = window.__agyEnvCbs || {};
          if (!window.__agyEnvCb) {
            window.__agyEnvCb = function (id, raw) {
              var fn = window.__agyEnvCbs && window.__agyEnvCbs[id];
              if (fn) {
                delete window.__agyEnvCbs[id];
                try {
                  fn(raw ? JSON.parse(raw) : null);
                } catch (e) {
                  fn({ error: String(e) });
                }
              }
            };
          }
          var reqId = 'env_' + Date.now() + '_' + Math.random().toString(36).slice(2);
          window.__agyEnvCbs[reqId] = resolve;
          if (hasArg) br[am](tk, arg, reqId);
          else br[am](tk, reqId);
          return;
        }
        resolve(hasArg ? callNativeJson(m, arg) : callNativeJson(m));
      } catch (ex) {
        resolve({ error: String(ex) });
      }
    });
  }

  function mapShizukuStatus(st) {
    var shSt = st && st.shizukuStatus ? String(st.shizukuStatus) : 'loading';
    if (shSt === 'authorized') {
      return { status: shSt, label: t('Running & Authorized', '已啟動且已授權'), tone: 'green' };
    }
    if (shSt === 'not_running') {
      return { status: shSt, label: t('Shizuku Not Running', 'Shizuku 未運行'), tone: 'orange' };
    }
    if (shSt === 'not_installed') {
      return { status: shSt, label: t('Shizuku Not Installed', '未安裝 Shizuku'), tone: 'red' };
    }
    if (shSt === 'loading') {
      return { status: shSt, label: t('Checking...', '檢查中...'), tone: 'orange' };
    }
    return { status: shSt, label: t('Unauthorized', '未授權'), tone: 'red' };
  }

  function mapRootStatus(st) {
    if (!st) {
      return {
        status: 'loading',
        label: t('Checking...', '檢查中...'),
        tone: 'orange',
        appRootAuthorized: false,
        deviceRootDetected: false
      };
    }
    var raw = st.rootStatus ? String(st.rootStatus) : 'unavailable';
    var appRootAuthorized = raw === 'authorized' ? (st.appRootAuthorized !== false) : false;
    var deviceRootDetected = typeof st.deviceRootDetected === 'boolean'
      ? st.deviceRootDetected
      : (raw === 'authorized' || raw === 'adb_only' || raw === 'detected');

    if (raw === 'authorized') {
      return {
        status: 'authorized',
        label: t('App Root Authorized', '已取得 Root 授權'),
        tone: 'green',
        appRootAuthorized: appRootAuthorized,
        deviceRootDetected: deviceRootDetected
      };
    }
    if (raw === 'adb_only') {
      return {
        status: 'adb_only',
        label: t('Root Enabled (ADB Only)', 'Root 已開啟（僅 ADB）'),
        tone: 'orange',
        appRootAuthorized: false,
        deviceRootDetected: true
      };
    }
    if (raw === 'detected') {
      return {
        status: 'detected',
        label: t('Device Root Open (App Unauthorized)', 'Root 已開啟，應用未授權'),
        tone: 'orange',
        appRootAuthorized: false,
        deviceRootDetected: true
      };
    }
    if (raw === 'pending') {
      return {
        status: 'pending',
        label: t('Root Check Pending / Timed Out', '授權等待／逾時'),
        tone: 'orange',
        appRootAuthorized: false,
        deviceRootDetected: deviceRootDetected
      };
    }
    if (raw === 'denied') {
      return {
        status: 'denied',
        label: t('su Detected (Denied)', '偵測到 su（未授權）'),
        tone: 'orange',
        appRootAuthorized: false,
        deviceRootDetected: deviceRootDetected
      };
    }
    return {
      status: 'unavailable',
      label: t('Unavailable', '未偵測到可用 Root'),
      tone: 'neutral',
      appRootAuthorized: false,
      deviceRootDetected: deviceRootDetected
    };
  }

  function mapInstallState(st) {
    if (!st) {
      return {
        status: 'checking',
        label: t('Checking...', '檢查中...'),
        tone: 'orange',
        message: '',
        pendingPackages: [],
        architecture: '',
        updatedAt: 0,
        isReady: false,
        showErrorBanner: false
      };
    }

    var ei = st.environmentInstall && typeof st.environmentInstall === 'object'
      ? st.environmentInstall
      : {};
    var rawStatus = ei.status ? String(ei.status) : '';
    var pending = Array.isArray(ei.pendingPackages)
      ? ei.pendingPackages.filter(Boolean).map(String)
      : [];
    var arch = String(ei.architecture || st.environmentArchitecture || '');
    var message = ei.message ? String(ei.message) : '';
    var updatedAt = Number(ei.updatedAt || 0) || 0;
    var prefixOk = st.prefixInstalled !== false;
    var pkgOk = st.pkgOk !== false;

    if (rawStatus === 'installing-bootstrap') {
      return {
        status: 'installing-bootstrap',
        label: t('Installing Bootstrap', '正在安裝基礎環境'),
        tone: 'orange',
        message: message,
        pendingPackages: pending,
        architecture: arch,
        updatedAt: updatedAt,
        isReady: false,
        showErrorBanner: false
      };
    }
    if (rawStatus === 'installing-packages') {
      return {
        status: 'installing-packages',
        label: t('Installing Packages', '正在下載必要套件'),
        tone: 'orange',
        message: message,
        pendingPackages: pending,
        architecture: arch,
        updatedAt: updatedAt,
        isReady: false,
        showErrorBanner: false
      };
    }
    if (rawStatus === 'pending-retry') {
      return {
        status: 'pending-retry',
        label: t('Pending Retry', '等待網路／重試中'),
        tone: 'orange',
        message: message || t('Some packages are waiting for network or retry; installed tools are preserved.', '部分套件等待網路或下次重試；已完成項目保留。'),
        pendingPackages: pending,
        architecture: arch,
        updatedAt: updatedAt,
        isReady: false,
        showErrorBanner: false
      };
    }
    if (rawStatus === 'failed') {
      return {
        status: 'failed',
        label: t('Install Failed', '安裝失敗'),
        tone: 'red',
        message: message || t('Environment setup failed.', '環境安裝失敗。'),
        pendingPackages: pending,
        architecture: arch,
        updatedAt: updatedAt,
        isReady: false,
        showErrorBanner: true
      };
    }
    if (rawStatus === 'ready') {
      if (prefixOk && pkgOk && pending.length === 0) {
        return {
          status: 'ready',
          label: t('Ready', '已就緒'),
          tone: 'green',
          message: message,
          pendingPackages: pending,
          architecture: arch,
          updatedAt: updatedAt,
          isReady: true,
          showErrorBanner: false
        };
      }
      return {
        status: 'repair-needed',
        label: t('Repair / Packages Needed', '需修復或補齊套件'),
        tone: 'orange',
        message: message,
        pendingPackages: pending,
        architecture: arch,
        updatedAt: updatedAt,
        isReady: false,
        showErrorBanner: false
      };
    }

    var tools = Array.isArray(st.tools) ? st.tools : [];
    var allToolsInstalled = tools.length === 0 || tools.every(function (item) { return Boolean(item && item.installed); });
    if (st.prefixInstalled === true && st.pkgOk === true && pending.length === 0 && allToolsInstalled) {
      return {
        status: 'ready',
        label: t('Ready', '已就緒'),
        tone: 'green',
        message: message,
        pendingPackages: pending,
        architecture: arch,
        updatedAt: updatedAt,
        isReady: true,
        showErrorBanner: false
      };
    }
    if (st.prefixInstalled === false || st.pkgOk === false) {
      return {
        status: 'repair-needed',
        label: t('Repair / Packages Needed', '需修復或補齊套件'),
        tone: 'orange',
        message: message,
        pendingPackages: pending,
        architecture: arch,
        updatedAt: updatedAt,
        isReady: false,
        showErrorBanner: false
      };
    }
    return {
      status: 'checking',
      label: t('Checking...', '檢查中...'),
      tone: 'orange',
      message: message,
      pendingPackages: pending,
      architecture: arch,
      updatedAt: updatedAt,
      isReady: false,
      showErrorBanner: false
    };
  }

  function buildComponent(E) {
    var h = E.createElement;

    return function AgyEnvironmentSettings(props) {
      props = props || {};
      var suiMod = getSettingsUIModule();
      if (suiMod && typeof suiMod.ensureStyles === 'function') {
        try { suiMod.ensureStyles(); } catch (_) {}
      }
      var ui = suiMod && typeof suiMod.createSettingsUI === 'function'
        ? suiMod.createSettingsUI(props)
        : null;

      var invokeNative = typeof props.callNativeAsync === 'function' ? props.callNativeAsync : callNativeAsync;

      var stTuple = E.useState(props.initialStatus !== undefined ? props.initialStatus : null);
      var st = stTuple[0], setSt = stTuple[1];
      var busyTuple = E.useState(false);
      var busy = busyTuple[0], setBusy = busyTuple[1];
      var msgTuple = E.useState('');
      var msg = msgTuple[0], setMsg = msgTuple[1];
      var instToolTuple = E.useState('');
      var installingTool = instToolTuple[0], setInstallingTool = instToolTuple[1];
      var toolMsgTuple = E.useState('');
      var toolMsg = toolMsgTuple[0], setToolMsg = toolMsgTuple[1];
      var langTuple = E.useState(0);
      var setLangBump = langTuple[1];

      E.useEffect(function () {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
        var onLang = function () { setLangBump(function (x) { return x + 1; }); };
        window.addEventListener('ag-i18n-change', onLang);
        return function () { window.removeEventListener('ag-i18n-change', onLang); };
      }, []);

      var aliveRef = E.useRef(true);
      E.useEffect(function () {
        aliveRef.current = true;
        return function () { aliveRef.current = false; };
      }, []);

      var refresh = E.useCallback(function () {
        setBusy(true);
        return invokeNative('getEnvStatus').then(function (r) {
          if (!aliveRef.current) return;
          if (r && !r.error) setSt(r);
          else if (r && r.error) setMsg(String(r.error));
          setBusy(false);
        });
      }, [invokeNative]);

      E.useEffect(function () {
        if (props.skipAutoRefresh) return;
        var tid = setTimeout(function () {
          if (aliveRef.current) refresh();
        }, 320);
        if (typeof window !== 'undefined') {
          window.__agOnShizukuPermissionResult = function () {
            if (aliveRef.current) refresh();
          };
        }
        var onVis = function () {
          if (typeof document !== 'undefined' && document.visibilityState === 'visible' && aliveRef.current) {
            refresh();
          }
        };
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener('visibilitychange', onVis);
        }
        return function () {
          clearTimeout(tid);
          if (typeof window !== 'undefined') {
            try { delete window.__agOnShizukuPermissionResult; } catch (_) {}
          }
          if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
            document.removeEventListener('visibilitychange', onVis);
          }
        };
      }, [refresh, props.skipAutoRefresh]);

      var onReqShizuku = function () {
        setBusy(true);
        invokeNative('requestShizukuPermission').then(function (r) {
          if (!aliveRef.current) return;
          setMsg((r && r.message) || t('Shizuku permission request sent', '已發出 Shizuku 授權請求'));
          refresh();
        });
      };

      var onTestRish = function () {
        setBusy(true);
        invokeNative('testRish').then(function (r) {
          if (!aliveRef.current) return;
          setMsg('rish -c id => ' + ((r && r.output) || t('(no output)', '(無輸出)')));
          refresh();
        });
      };

      var onRepair = function () {
        setBusy(true);
        invokeNative('repairEnvironment').then(function (r) {
          if (!aliveRef.current) return;
          setMsg(((r && r.summary) || '') + (r && r.output ? '\n' + r.output : ''));
          refresh();
        });
      };

      var onInstallTool = function (tool) {
        if (busy || installingTool || !tool || !tool.name) return;
        setInstallingTool(tool.name);
        setToolMsg(
          t('Downloading and installing ', '正在透過 pkg 下載並安裝 ') +
          tool.name +
          (tool.pkg ? (' (' + tool.pkg + ')') : '') +
          t(', please wait...', '，請稍候...')
        );
        invokeNative('installEnvTool', tool.name).then(function (r) {
          if (!aliveRef.current) return;
          setInstallingTool('');
          var ok = Boolean(r && r.ok);
          setToolMsg(
            (ok
              ? (t('Installed: ', '安裝完成：') + tool.name + (r && r.version ? (' (' + r.version + ')') : ''))
              : (t('Install failed: ', '安裝失敗：') + tool.name)) +
            (r && r.output ? '\n' + r.output : '')
          );
          refresh();
        });
      };

      var sh = mapShizukuStatus(st);
      var rt = mapRootStatus(st);
      var inst = mapInstallState(st);
      var tools = (st && Array.isArray(st.tools)) ? st.tools : [];

      var Badge = ui ? ui.StatusBadge : function (bp) {
        return h('span', {
          'data-testid': bp['data-testid'],
          'data-tone': bp.tone || 'neutral',
          className: 'inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border agy-badge-' + (bp.tone || 'neutral')
        }, bp.text);
      };
      var Section = ui ? ui.DetailSection : function (sp) {
        return h('section', { 'data-testid': sp['data-testid'], className: 'space-y-2' }, sp.children);
      };
      var Card = ui ? ui.CardContainer : function (cp) {
        return h('div', { className: 'rounded-xl border border-border divide-y divide-border' }, cp.children);
      };
      var Row = ui ? ui.SettingsRow : function (rp) {
        return h('div', { 'data-testid': rp['data-testid'], className: 'px-3 py-2 flex items-center justify-between gap-2' },
          h('div', null, rp.label, rp.description ? h('div', { className: 'text-xs text-muted-foreground' }, rp.description) : null),
          rp.rightElement || null
        );
      };
      var Btn = ui ? ui.ActionButton : function (ap) {
        return h('button', Object.assign({ type: 'button' }, ap), ap.children);
      };

      var archValue = (st && st.environmentArchitecture) || inst.architecture || '...';
      var assetRootDesc = (st && st.environmentAssetRoot)
        ? (t('Asset root: ', '資產路徑：') + st.environmentAssetRoot)
        : (st ? undefined : t('Checking...', '檢查中...'));

      var installDescParts = [];
      if (inst.message) installDescParts.push(inst.message);
      if (inst.pendingPackages.length > 0) {
        installDescParts.push(t('Pending packages: ', '待處理套件：') + inst.pendingPackages.join(', '));
      }
      var installDesc = installDescParts.length > 0 ? installDescParts.join(' · ') : undefined;

      var rootScopeDesc = rt.status === 'adb_only'
        ? t('ADB Root is active, but the app process has no su / uid=0 access.', 'ADB Root 通道已開啟，但應用程式本身未取得 su／uid=0 權限。')
        : rt.status === 'detected'
          ? t('Device Root switch is open, but no app su channel is available.', '裝置 Root 開關已開啟，應用尚無可用的 su 通道。')
          : undefined;

      var bodyChildren = [
        st && st.error ? h('div', {
          role: 'alert',
          'data-testid': 'agy-env-bridge-error',
          className: 'p-2.5 rounded-lg agy-banner-error text-xs break-words'
        }, String(st.error)) : null,

        h(Section, {
          title: t('Shizuku System Permissions', 'Shizuku 系統權限'),
          subtitle: t('Execute ADB-shell-level operations via built-in rish bridge (pm install, logcat, dumpsys).', '透過內置 rish 橋接執行 ADB Shell 等級操作（pm install、logcat、dumpsys）。'),
          collapsible: false,
          forceExpanded: true,
          'data-testid': 'agy-env-shizuku-section'
        },
          h(Card, null,
            h(Row, {
              'data-testid': 'agy-env-shizuku-status-row',
              label: t('Shizuku Status', 'Shizuku 狀態'),
              description: (st && st.shizukuDetail) || t('Checking...', '檢查中...'),
              rightElement: h(Badge, {
                'data-testid': 'agy-env-shizuku-badge',
                text: sh.label,
                tone: sh.tone
              })
            }),
            h('div', { className: 'px-3 py-2.5 flex flex-col gap-2' },
              h('div', { className: 'flex flex-col gap-0.5' },
                h('span', { className: 'text-foreground' }, t('Permissions & Connection Test', '權限與連線測試')),
                h('span', { className: 'text-sm text-muted-foreground' }, t('Request Android API_V23 permission or test rish -c "id"', '請求 Android API_V23 權限或測試 rish -c "id"'))
              ),
              h('div', { className: 'flex flex-wrap items-center gap-2 pt-0.5' },
                h(Btn, {
                  variant: 'primary',
                  size: 'sm',
                  'data-testid': 'agy-env-req-shizuku-btn',
                  disabled: busy || !!installingTool,
                  onClick: onReqShizuku
                }, t('Request Shizuku Permission', '一鍵請求 Shizuku 授權')),
                h(Btn, {
                  variant: 'secondary',
                  size: 'sm',
                  'data-testid': 'agy-env-test-rish-btn',
                  disabled: busy || !!installingTool,
                  onClick: onTestRish
                }, t('Test rish Connection', '測試 rish 連線'))
              )
            )
          ),
          msg ? h('pre', {
            'data-testid': 'agy-env-action-output',
            className: 'mt-2 p-3 rounded-lg bg-muted border border-border text-xs font-mono whitespace-pre-wrap break-all text-foreground select-text'
          }, msg) : null
        ),

        h(Section, {
          title: t('Root Permission Status (Fallback)', 'Root 權限狀態（備援通道）'),
          collapsible: false,
          forceExpanded: true,
          'data-testid': 'agy-env-root-section'
        },
          h(Card, null,
            h(Row, {
              'data-testid': 'agy-env-root-status-row',
              label: t('su Permission Detection', 'su 權限偵測'),
              description: (st && st.rootDetail) || t('Checking...', '檢查中...'),
              rightElement: h(Badge, {
                'data-testid': 'agy-env-root-badge',
                text: rt.label,
                tone: rt.tone
              })
            }),
            h(Row, {
              'data-testid': 'agy-env-root-flags-row',
              label: t('Root Channel Scope', 'Root 通道權限範圍'),
              description: rootScopeDesc,
              rightElement: h('div', { className: 'flex flex-wrap items-center gap-1.5 justify-end' },
                h(Badge, {
                  'data-testid': 'agy-env-app-root-badge',
                  text: rt.appRootAuthorized
                    ? t('App Root: true', '應用 Root：已授權')
                    : t('App Root: false', '應用 Root：未授權'),
                  tone: rt.appRootAuthorized ? 'green' : 'neutral'
                }),
                h(Badge, {
                  'data-testid': 'agy-env-device-root-badge',
                  text: rt.deviceRootDetected
                    ? t('Device Root: true', '裝置 Root：已開啟')
                    : t('Device Root: false', '裝置 Root：未偵測'),
                  tone: rt.deviceRootDetected ? (rt.appRootAuthorized ? 'green' : 'orange') : 'neutral'
                })
              )
            })
          )
        ),

        h(Section, {
          title: t('Built-in Environment & Toolchain', '內置環境與套件工具鏈'),
          collapsible: false,
          forceExpanded: true,
          'data-testid': 'agy-env-toolchain-section'
        },
          h(Card, null,
            h(Row, {
              'data-testid': 'agy-env-arch-row',
              label: t('Environment Architecture', '環境架構'),
              description: assetRootDesc,
              rightElement: h(Badge, {
                'data-testid': 'agy-env-arch-badge',
                'data-no-i18n': '1',
                text: archValue,
                tone: (st && st.environmentArchitecture) ? 'neutral' : 'orange'
              })
            }),
            h(Row, {
              'data-testid': 'agy-env-install-row',
              label: t('Environment Install Status', '環境安裝進度'),
              description: installDesc,
              rightElement: h(Badge, {
                'data-testid': 'agy-env-install-badge',
                text: inst.label,
                tone: inst.tone
              })
            }),
            h(Row, {
              'data-testid': 'agy-env-prefix-row',
              label: t('$PREFIX Path', '$PREFIX 路徑'),
              rightElement: h('span', {
                'data-no-i18n': '1',
                className: 'text-xs font-mono text-muted-foreground select-text break-all'
              }, (st && st.prefix) || '...')
            }),
            h(Row, {
              'data-testid': 'agy-env-pkg-row',
              label: t('pkg Package Manager Check (pkg selftest)', 'pkg 套件管理檢查 (pkg selftest)'),
              description: (st && st.pkgDetail) || (st ? '' : t('Checking...', '檢查中...')),
              rightElement: h(Badge, {
                'data-testid': 'agy-env-pkg-badge',
                text: st ? (st.pkgOk ? t('OK', '正常') : t('Repair Needed', '需修復')) : t('Checking...', '檢查中...'),
                tone: st ? (st.pkgOk ? 'green' : 'orange') : 'orange'
              })
            }),
            h('div', { className: 'px-3 py-2.5 flex flex-col gap-2' },
              h('div', { className: 'flex flex-col gap-0.5' },
                h('span', { className: 'text-foreground' }, t('Script Repair & Permission Reset', '腳本修復與權限重設')),
                h('span', { className: 'text-sm text-muted-foreground' }, t('Fix CRLF line endings, shebang paths, and +x / rish_shizuku.dex permissions', '修復 CRLF 換行符、shebang 路徑與 +x / rish_shizuku.dex 權限'))
              ),
              h('div', { className: 'flex flex-wrap items-center gap-2 pt-0.5' },
                h(Btn, {
                  variant: 'secondary',
                  size: 'sm',
                  'data-testid': 'agy-env-refresh-btn',
                  disabled: busy || !!installingTool,
                  onClick: refresh
                }, t('Refresh', '重新整理')),
                h(Btn, {
                  variant: 'secondary',
                  size: 'sm',
                  'data-testid': 'agy-env-repair-btn',
                  disabled: busy || !!installingTool,
                  onClick: onRepair
                }, t('Repair Environment / Reset Permissions', '修復環境／重設腳本權限'))
              )
            )
          ),

          inst.showErrorBanner ? h('div', {
            role: 'alert',
            'data-testid': 'agy-env-install-error',
            className: 'mt-2 p-2.5 rounded-lg agy-banner-error text-xs break-words'
          },
            inst.message +
            (inst.pendingPackages.length > 0 ? (' · ' + t('Pending packages: ', '待處理套件：') + inst.pendingPackages.join(', ')) : '')
          ) : null,

          (!inst.showErrorBanner && (inst.status === 'pending-retry' || inst.pendingPackages.length > 0)) ? h('div', {
            role: 'status',
            'data-testid': 'agy-env-pending-packages',
            className: 'mt-2 p-2.5 rounded-lg agy-banner-warning text-xs break-words'
          },
            (inst.pendingPackages.length > 0
              ? (t('Pending packages: ', '待處理套件：') + inst.pendingPackages.join(', '))
              : t('Pending retry', '等待網路／重試中')) +
            (inst.status === 'pending-retry'
              ? (' — ' + t('Installed tools remain preserved.', '已完成項目保留。'))
              : '')
          ) : null,

          tools.length > 0 ? h('div', { 'data-testid': 'agy-env-tools-card', className: 'mt-2' },
            h(Card, null,
              tools.map(function (tool) {
                var isWarnVersion = tool.installed && String(tool.version || '').trim().toLowerCase().indexOf('exit ') === 0;
                return h(Row, {
                  key: tool.name,
                  'data-testid': 'agy-env-tool-row-' + tool.name,
                  label: tool.name,
                  description: (!tool.installed && tool.pkg) ? (t('Package: ', '套件：') + tool.pkg) : undefined,
                  rightElement: tool.installed
                    ? (isWarnVersion
                        ? h(Badge, {
                            'data-testid': 'agy-env-tool-status-' + tool.name,
                            'data-no-i18n': '1',
                            text: tool.version,
                            tone: 'orange'
                          })
                        : h('span', {
                            'data-testid': 'agy-env-tool-status-' + tool.name,
                            'data-no-i18n': '1',
                            className: 'inline-flex items-center px-2 py-0.5 rounded-md text-xs font-mono border agy-badge-green select-text'
                          }, tool.version || t('Installed', '已安裝')))
                    : h('div', { className: 'flex items-center gap-2 shrink-0' },
                        h('span', { className: 'text-xs font-mono text-muted-foreground' }, t('Not installed', '未安裝')),
                        h(Btn, {
                          variant: 'primary',
                          size: 'sm',
                          'data-testid': 'agy-env-tool-install-' + tool.name,
                          disabled: busy || !!installingTool,
                          onClick: function () { onInstallTool(tool); }
                        }, installingTool === tool.name ? t('Downloading...', '下載中...') : t('Install', '下載'))
                      )
                });
              })
            )
          ) : null,

          toolMsg ? h('pre', {
            'data-testid': 'agy-env-tool-output',
            className: 'mt-2 p-3 rounded-lg bg-muted border border-border text-xs font-mono whitespace-pre-wrap break-all text-foreground select-text max-h-48 overflow-y-auto'
          }, toolMsg) : null
        )
      ];

      if (props.YU) {
        return h.apply(null, [
          props.YU,
          {
            title: t('Permissions & Environment', '權限與執行環境'),
            description: t('Manage Shizuku privilege escalation, Root detection, and built-in Bionic dev toolchain.', '管理 Shizuku 系統提權、Root 偵測與內置 Bionic 開發工具鏈狀態。')
          }
        ].concat(bodyChildren));
      }

      return h.apply(null, ['div', { className: 'flex flex-col gap-4' }].concat(bodyChildren));
    };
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
    render: render,
    mapRootStatus: mapRootStatus,
    mapInstallState: mapInstallState,
    mapShizukuStatus: mapShizukuStatus,
    callNativeAsync: callNativeAsync
  };

  root.__agyEnvSettings = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
}
__agyInitEnvSettings();

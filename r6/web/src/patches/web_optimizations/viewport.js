/**
 * patches/web_optimizations/viewport.js - keep --agy-vvh/--agy-vvw honest,
 * coordinate smooth portrait <-> landscape & mobile <-> desktop transitions,
 * preserve scroll positions across dxd <-> wxd remounts, and expose
 * window.__agOnOrientationChanged / window.__agyOrientation.
 */
function installViewport(global, doc) {
  var MOBILE_BREAKPOINT = 640;
  var PHONE_SHORT_SIDE_BREAKPOINT = 600;
  var SHORT_VIEWPORT_HEIGHT = 520;
  var listeners = [];
  var savedScroll = { chat: 0, sidebar: 0, settings: 0, main: 0 };
  var lastPathname = (global.location && global.location.pathname) || '';
  var rotating = false;
  var settleTimer = 0;
  var enterTimer = 0;
  var restoreTimer = 0;
  var nativeRafId = 0;
  var activeNativeSeq = 0;
  var activeTargetLandscape = null;
  var activeNativeStartedAt = 0;
  var nativeLockActive = false;
  var lastNativeTs = 0;
  var lastNativeManaged = false;

  function isDesktopModeEnabled() {
    try {
      if (global.Android && typeof global.Android.isDesktopMode === 'function') {
        if (global.Android.isDesktopMode()) return true;
      }
    } catch (e) {}
    try {
      var val = global.localStorage && global.localStorage.getItem('ag_desktop_mode');
      if (val === '1' || val === 'true') return true;
    } catch (e) {}
    return false;
  }

  function getViewportWidth() {
    return (
      (doc.body && doc.body.clientWidth) ||
      (doc.documentElement && doc.documentElement.clientWidth) ||
      global.innerWidth ||
      0
    );
  }

  function getViewportHeight() {
    var vv = global.visualViewport;
    return (
      (vv && vv.height) ||
      global.innerHeight ||
      (doc.documentElement && doc.documentElement.clientHeight) ||
      0
    );
  }

  function updateViewportVars() {
    try {
      if (!doc.documentElement) return;
      var h = Math.round(getViewportHeight());
      var w = Math.round(getViewportWidth());
      if (h > 0) doc.documentElement.style.setProperty('--agy-vvh', h + 'px');
      if (w > 0) doc.documentElement.style.setProperty('--agy-vvw', w + 'px');
      if (w > 0 && h > 0) {
        doc.documentElement.style.setProperty('--agy-short-side', Math.min(w, h) + 'px');
      }
    } catch (e) {}
  }

  function applyDeviceClasses(st) {
    try {
      var el = doc && doc.documentElement;
      if (!el || !st) return;
      el.setAttribute('data-agy-device', st.deviceClass);
      el.setAttribute('data-agy-short-viewport', st.shortViewport ? '1' : '0');
      if (el.classList) {
        el.classList.toggle('agy-device-phone-portrait', st.deviceClass === 'phone-portrait');
        el.classList.toggle('agy-device-phone-landscape', st.deviceClass === 'phone-landscape');
        el.classList.toggle('agy-device-tablet', st.deviceClass === 'tablet');
        el.classList.toggle('agy-phone', !!st.isPhone);
        el.classList.toggle('agy-short-viewport', !!st.shortViewport);
      }
    } catch (e) {}
  }

  function computeState(hint) {
    var w = Math.round(getViewportWidth());
    var h = Math.round(getViewportHeight());
    var desktop = isDesktopModeEnabled();
    var effectiveW = w > 0 ? w : (hint && hint.widthDp) || 0;
    var effectiveH = h > 0 ? h : (hint && hint.heightDp) || 0;
    var isLandscape = (hint && typeof hint.isLandscape === 'boolean' && w === lastState.width)
      ? hint.isLandscape
      : (effectiveW > effectiveH);
    var shortSide = (effectiveW > 0 && effectiveH > 0)
      ? Math.min(effectiveW, effectiveH)
      : (effectiveW > 0 ? effectiveW : effectiveH);
    var isPhone = !desktop && shortSide > 0 && shortSide < PHONE_SHORT_SIDE_BREAKPOINT;
    var deviceClass = isPhone
      ? (isLandscape ? 'phone-landscape' : 'phone-portrait')
      : 'tablet';
    var shortViewport = effectiveH > 0 && effectiveH < SHORT_VIEWPORT_HEIGHT;
    var layoutMode = (!desktop && effectiveW > 0 && effectiveW < MOBILE_BREAKPOINT)
      ? 'mobile'
      : 'desktop';
    return {
      orientation: isLandscape ? 'landscape' : 'portrait',
      isLandscape: isLandscape,
      layoutMode: layoutMode,
      deviceClass: deviceClass,
      isPhone: isPhone,
      shortViewport: shortViewport,
      shortSide: shortSide,
      desktopMode: desktop,
      width: w,
      height: h,
      effectiveWidth: effectiveW,
      effectiveHeight: effectiveH
    };
  }

  var lastState = {
    orientation: 'portrait',
    isLandscape: false,
    layoutMode: 'mobile',
    deviceClass: 'phone-portrait',
    isPhone: true,
    shortViewport: false,
    shortSide: 0,
    desktopMode: false,
    width: 0,
    height: 0,
    effectiveWidth: 0,
    effectiveHeight: 0
  };
  lastState = computeState();
  applyDeviceClasses(lastState);

  // Inject responsive phone/tablet/short-viewport layout CSS (WebView 110 safe).
  try {
    if (!doc.querySelector('style[data-agy="responsive-layout"]')) {
      var respStyle = doc.createElement('style');
      respStyle.setAttribute('data-agy', 'responsive-layout');
      respStyle.textContent =
        // Sidebar top spacer & header compactness on landscape phones / short viewports.
        // Keep :empty docked spacer >= 40px (m.heightPx) so fixed titlebar icons never overlap New Conversation.
        'html.agy-device-phone-landscape [data-agy-sidebar-top-spacer="1"]:empty,' +
        'html.agy-short-viewport [data-agy-sidebar-top-spacer="1"]:empty{' +
        'min-height:40px !important;margin-bottom:0 !important;}' +
        'html.agy-device-phone-landscape [data-agy-sidebar-top-spacer="1"]:not(:empty),' +
        'html.agy-short-viewport [data-agy-sidebar-top-spacer="1"]:not(:empty){' +
        'height:34px !important;padding-top:2px !important;margin-bottom:4px !important;}' +
        // Sidebar navigation items (Atd) compact density on portrait & landscape phones.
        'html.agy-phone [data-testid="sidebar-navigation-items"]{gap:2px !important;}' +
        'html.agy-phone [data-testid="sidebar-navigation-items"] button,' +
        'html.agy-phone [data-testid="sidebar-navigation-items"] a{' +
        'padding-top:4px !important;padding-bottom:4px !important;padding-left:8px !important;padding-right:8px !important;' +
        'min-height:30px !important;font-size:13px !important;line-height:18px !important;}' +
        'html.agy-short-viewport [data-testid="sidebar-navigation-items"] button,' +
        'html.agy-short-viewport [data-testid="sidebar-navigation-items"] a{' +
        'padding-top:3px !important;padding-bottom:3px !important;' +
        'min-height:26px !important;font-size:12px !important;line-height:16px !important;}' +
        'html.agy-phone [data-agy-sidebar-divider="1"]{margin-top:4px !important;margin-bottom:2px !important;}' +
        'html.agy-phone [data-sidebar-scroll-container="true"],' +
        'html.agy-phone [data-agy-desktop-sidebar-scroll="1"]{' +
        'padding-top:4px !important;padding-bottom:4px !important;gap:6px !important;}' +
        'html.agy-short-viewport [data-sidebar-scroll-container="true"],' +
        'html.agy-short-viewport [data-agy-desktop-sidebar-scroll="1"]{' +
        'padding-top:2px !important;padding-bottom:2px !important;gap:4px !important;}' +
        // Sidebar footer (ztd + quota widget) compact density.
        'html.agy-phone [data-agy-sidebar-footer="1"]{' +
        'padding-top:2px !important;padding-bottom:max(4px,env(safe-area-inset-bottom)) !important;}' +
        'html.agy-phone [data-agy-sidebar-footer="1"] [data-testid="settings-button"]{' +
        'padding-top:4px !important;padding-bottom:4px !important;min-height:30px !important;' +
        'font-size:13px !important;line-height:18px !important;}' +
        'html.agy-short-viewport [data-agy-sidebar-footer="1"] [data-testid="settings-button"]{' +
        'padding-top:3px !important;padding-bottom:3px !important;min-height:26px !important;' +
        'font-size:12px !important;line-height:16px !important;}' +
        'html.agy-phone [data-testid="agy-sidebar-quota-rings"]{padding-bottom:2px !important;gap:4px !important;}' +
        'html.agy-phone [data-testid="agy-sidebar-quota-rings"] button{padding:2px 5px !important;gap:4px !important;border-radius:7px !important;}' +
        'html.agy-phone [data-testid="agy-sidebar-quota-rings"] svg{width:24px !important;height:24px !important;}' +
        'html.agy-short-viewport [data-testid="agy-sidebar-quota-rings"]{padding-bottom:1px !important;}' +
        'html.agy-short-viewport [data-testid="agy-sidebar-quota-rings"] svg{width:20px !important;height:20px !important;}' +
        // Near-fullscreen Settings modal on landscape phone & short viewports.
        'html.agy-device-phone-landscape .settings-modal-backdrop,' +
        'html.agy-short-viewport .settings-modal-backdrop{padding:4px !important;}' +
        'html.agy-device-phone-landscape .settings-modal-container,' +
        'html.agy-short-viewport .settings-modal-container{' +
        'max-width:100% !important;width:100% !important;' +
        'max-height:calc(100vh - 8px) !important;max-height:calc(100dvh - 8px) !important;' +
        'border-radius:12px !important;}' +
        // Dedicated Settings header bar & close button separation.
        '[data-agy-settings-header="1"]{height:44px;min-height:44px;padding:0 48px 0 16px;}' +
        '[data-agy-settings-close="1"].agy-settings-close-in-header{top:8px !important;right:12px !important;}' +
        'html.agy-phone [data-agy-settings-header="1"],' +
        'html.agy-short-viewport [data-agy-settings-header="1"]{' +
        'height:36px !important;min-height:36px !important;padding:0 44px 0 12px !important;}' +
        'html.agy-phone [data-agy-settings-close="1"].agy-settings-close-in-header,' +
        'html.agy-short-viewport [data-agy-settings-close="1"].agy-settings-close-in-header{' +
        'top:2px !important;right:6px !important;width:32px !important;height:32px !important;min-height:32px !important;}' +
        'html.agy-short-viewport [data-agy-settings-fullscreen-bar="1"]{height:38px !important;}' +
        // Settings left sidebar (w3b) & Account footer compact density.
        'html.agy-phone [data-testid="settings-sidebar"] > div:first-child,' +
        'html.agy-short-viewport [data-testid="settings-sidebar"] > div:first-child{' +
        'padding-top:6px !important;padding-bottom:6px !important;gap:2px !important;}' +
        'html.agy-phone [data-testid="settings-sidebar"] h1,' +
        'html.agy-phone [data-testid="settings-sidebar"] h2,' +
        'html.agy-short-viewport [data-testid="settings-sidebar"] h1,' +
        'html.agy-short-viewport [data-testid="settings-sidebar"] h2{' +
        'font-size:11px !important;line-height:16px !important;}' +
        'html.agy-phone [data-testid="settings-sidebar"] [data-testid^="settings-nav-item-"],' +
        'html.agy-short-viewport [data-testid="settings-sidebar"] [data-testid^="settings-nav-item-"]{' +
        'padding:4px 8px !important;min-height:28px !important;font-size:12px !important;line-height:16px !important;}' +
        'html.agy-phone [data-testid="settings-sidebar"] [data-testid="settings-nav-item-Account"],' +
        'html.agy-short-viewport [data-testid="settings-sidebar"] [data-testid="settings-nav-item-Account"]{' +
        'padding:4px 8px !important;min-height:36px !important;gap:6px !important;}' +
        'html.agy-phone [data-agy-settings-account-footer="1"],' +
        'html.agy-short-viewport [data-agy-settings-account-footer="1"]{' +
        'padding-top:4px !important;padding-bottom:4px !important;}' +
        'html.agy-phone [data-testid="settings-nav-item-Account"] .text-sm,' +
        'html.agy-short-viewport [data-testid="settings-nav-item-Account"] .text-sm{font-size:11px !important;line-height:14px !important;}' +
        // Portrait Settings (A0b) compact list & Projects visibility.
        'html.agy-phone [data-agy-mobile-settings-root="1"] [data-testid^="settings-nav-item-"]{' +
        'padding:6px 10px !important;min-height:36px !important;font-size:13px !important;line-height:18px !important;}' +
        'html.agy-short-viewport [data-agy-mobile-settings-root="1"] [data-testid^="settings-nav-item-"]{' +
        'padding:4px 10px !important;min-height:32px !important;font-size:12px !important;line-height:16px !important;}' +
        'html.agy-phone [data-agy-mobile-settings-root="1"] [data-agy-settings-account-footer="1"]{padding:4px !important;}' +
        'html.agy-phone [data-agy-mobile-settings-root="1"] h2{font-size:11px !important;line-height:14px !important;}' +
        // YU Settings page inner body compact density on phone/short viewports.
        'html.agy-phone .agy-settings-page-body{padding:12px !important;gap:10px !important;}' +
        'html.agy-short-viewport .agy-settings-page-body{padding:10px 12px !important;gap:8px !important;}' +
        'html.agy-phone .agy-settings-page-body > .flex.flex-col.gap-8{gap:14px !important;}' +
        'html.agy-short-viewport .agy-settings-page-body > .flex.flex-col.gap-8{gap:10px !important;}' +
        'html.agy-phone .agy-settings-page-body h2{font-size:18px !important;line-height:24px !important;}' +
        'html.agy-short-viewport .agy-settings-page-body h2{font-size:16px !important;line-height:22px !important;}';
      (doc.head || doc.documentElement).appendChild(respStyle);
    }
  } catch (e) {}

  // Inject smooth rotation transition CSS (suppresses mid-reflow transition storms
  // and plays a crisp GPU settle animation once the new layout has painted).
  try {
    if (!doc.querySelector('style[data-agy="orientation-transition"]')) {
      var style = doc.createElement('style');
      style.setAttribute('data-agy', 'orientation-transition');
      style.textContent =
        'html.agy-rotating *,html.agy-rotating *::before,html.agy-rotating *::after{' +
        'transition:none !important;' +
        '}' +
        'html.agy-rotating .animate-fade-in,' +
        'html.agy-rotating .animate-modalFadeIn,' +
        'html.agy-rotating .animate-modalFadeOut{' +
        'animation:none !important;' +
        '}' +
        '@keyframes agyOrientSettleWeb{' +
        '0%{opacity:0.75;}' +
        '100%{opacity:1;}' +
        '}' +
        'html.agy-orient-enter-web #root{' +
        'animation:agyOrientSettleWeb 210ms cubic-bezier(0.22,1,0.36,1) both;' +
        '}' +
        '@media (prefers-reduced-motion:reduce){' +
        'html.agy-orient-enter-web #root{animation:none !important;}' +
        '}';
      (doc.head || doc.documentElement).appendChild(style);
    }
  } catch (e) {}

  function classifyScrollElement(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.hasAttribute('data-agy-settings-scroll')) return 'settings';
    if (el.getAttribute('data-sidebar-scroll-container') === 'true') return 'sidebar';
    if (el.getAttribute('data-testid') === 'chat-container') return 'chat';
    if (el.closest && el.closest('[role="dialog"],[aria-modal="true"]')) return 'settings';
    if (el.closest && el.closest('[data-agy-pager-chat="1"]')) return 'chat';
    if (el.tagName === 'MAIN') return 'main';
    return '';
  }

  function findScrollContainer(bucket) {
    if (bucket === 'settings') {
      var explicit = doc.querySelector('[data-agy-settings-scroll="1"]');
      if (explicit) return explicit;
      var dialog = doc.querySelector('[role="dialog"],[aria-modal="true"]');
      if (dialog) {
        var candidates = dialog.querySelectorAll('.overflow-y-auto,[data-radix-scroll-area-viewport]');
        for (var i = 0; i < candidates.length; i++) {
          if (candidates[i].scrollHeight > candidates[i].clientHeight + 4) {
            return candidates[i];
          }
        }
      }
      return null;
    }
    if (bucket === 'sidebar') {
      return doc.querySelector('[data-sidebar-scroll-container="true"]');
    }
    if (bucket === 'chat') {
      return (
        doc.querySelector('[data-testid="chat-container"]') ||
        doc.querySelector('[data-agy-pager-chat="1"] .overflow-y-auto') ||
        doc.querySelector('main .overflow-y-auto')
      );
    }
    if (bucket === 'main') {
      return doc.querySelector('main');
    }
    return null;
  }

  function captureCurrentScroll() {
    var buckets = ['settings', 'sidebar', 'chat', 'main'];
    for (var i = 0; i < buckets.length; i++) {
      var b = buckets[i];
      var el = findScrollContainer(b);
      if (el && el.scrollTop > 0) {
        savedScroll[b] = el.scrollTop;
      }
    }
  }

  function restoreSavedScroll() {
    var buckets = ['settings', 'sidebar', 'chat', 'main'];
    for (var i = 0; i < buckets.length; i++) {
      var b = buckets[i];
      var top = savedScroll[b];
      if (!top || top <= 0) continue;
      var el = findScrollContainer(b);
      if (el && el.scrollTop === 0 && el.scrollHeight > el.clientHeight) {
        var maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
        el.scrollTop = Math.min(top, maxTop);
      }
    }
  }

  doc.addEventListener(
    'scroll',
    function (e) {
      if (rotating) return;
      var curPath = (global.location && global.location.pathname) || '';
      if (curPath !== lastPathname) {
        lastPathname = curPath;
        savedScroll.chat = 0;
        savedScroll.main = 0;
      }
      var bucket = classifyScrollElement(e.target);
      if (bucket) {
        savedScroll[bucket] = e.target.scrollTop || 0;
      }
    },
    { passive: true, capture: true }
  );

  function clearEnterClasses() {
    if (enterTimer) {
      global.clearTimeout(enterTimer);
      enterTimer = 0;
    }
    if (doc.documentElement) {
      doc.documentElement.classList.remove('agy-orient-enter-native');
      doc.documentElement.classList.remove('agy-orient-enter-web');
    }
  }

  function notifySubscribers(detail) {
    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i](detail);
      } catch (e) {}
    }
    try {
      if (typeof global.CustomEvent === 'function') {
        global.dispatchEvent(new global.CustomEvent('agy:orientationchange', { detail: detail }));
      }
    } catch (e) {}
  }

  function signalNativeSettled(seq) {
    if (!seq) return;
    try {
      var br = global.Android;
      var tk = global.__AG_NATIVE_BRIDGE_TOKEN__;
      if (br && typeof br.onOrientationSettled === 'function' && tk) {
        br.onOrientationSettled(tk, seq);
      }
    } catch (e) {}
  }

  function finishTransition(useNativeAnim, nativeSeq) {
    settleTimer = 0;
    nativeLockActive = false;
    activeTargetLandscape = null;
    if (nativeRafId && typeof global.cancelAnimationFrame === 'function') {
      global.cancelAnimationFrame(nativeRafId);
      nativeRafId = 0;
    }
    updateViewportVars();
    var settled = computeState();
    applyDeviceClasses(settled);
    lastState = settled;
    rotating = false;
    notifySubscribers(settled);
    try {
      if (global.__agThemeSync && typeof global.__agThemeSync.sync === 'function') {
        global.__agThemeSync.sync(true);
      }
    } catch (e) {}
    restoreSavedScroll();
    try {
      if (global.__agI18n && typeof global.__agI18n.flush === 'function') {
        global.__agI18n.flush();
      } else if (global.__agI18n && typeof global.__agI18n.apply === 'function') {
        global.__agI18n.apply();
      }
    } catch (e) {}
    if (doc.documentElement) {
      doc.documentElement.classList.remove('agy-rotating');
      void doc.documentElement.offsetHeight;
    }
    if (restoreTimer) global.clearTimeout(restoreTimer);
    restoreTimer = global.setTimeout(function () {
      restoreTimer = 0;
      restoreSavedScroll();
    }, 120);

    if (useNativeAnim) {
      clearEnterClasses();
      if (nativeSeq) {
        if (typeof global.requestAnimationFrame === 'function') {
          global.requestAnimationFrame(function () {
            signalNativeSettled(nativeSeq);
          });
        } else {
          signalNativeSettled(nativeSeq);
        }
      }
      return;
    }

    var rootEl = doc.getElementById('root');
    clearEnterClasses();
    if (doc.documentElement) {
      void (rootEl && rootEl.offsetWidth);
      doc.documentElement.classList.add('agy-orient-enter-web');
      if (rootEl) {
        var onEnd = function (ev) {
          if (ev && ev.target !== rootEl) return;
          rootEl.removeEventListener('animationend', onEnd);
          clearEnterClasses();
        };
        rootEl.addEventListener('animationend', onEnd);
      }
      enterTimer = global.setTimeout(clearEnterClasses, 240);
    }
  }

  function isLayoutSettledForTarget(w, h, targetLand) {
    if (!(w > 0 && h > 0 && (targetLand ? w > h : h >= w))) {
      return false;
    }
    var vv = global.visualViewport;
    if (vv && vv.width > 0 && Math.abs((vv.scale || 1) - 1) <= 0.02) {
      if (Math.abs(Math.round(vv.width) - w) > 6) {
        return false;
      }
    }
    var expectMobile = !isDesktopModeEnabled() && w < MOBILE_BREAKPOINT;
    var pagerTrack = doc.querySelector('[data-agy-pager-track="1"]');
    var desktopShell = doc.querySelector('.agy-shell');
    if (expectMobile) {
      if (desktopShell && !pagerTrack) return false;
      var paneEl =
        doc.querySelector('[data-agy-pager-chat="1"]') ||
        doc.querySelector('[data-agy-pager-home="1"]') ||
        pagerTrack;
      if (paneEl) {
        var pw = Math.round(paneEl.getBoundingClientRect().width);
        if (pw > 0 && Math.abs(pw - w) > 16) return false;
      }
    } else {
      if (pagerTrack) return false;
      if (desktopShell) {
        var sw = Math.round(desktopShell.getBoundingClientRect().width);
        if (sw > 0 && sw < w - 12) return false;
      }
    }
    return true;
  }

  function triggerOrientationTransition(source, nativeInfo) {
    updateViewportVars();
    var next = computeState(nativeInfo);
    applyDeviceClasses(next);

    if (source === 'native') {
      lastNativeTs = Date.now();
      lastNativeManaged = !!(nativeInfo && nativeInfo.nativeManaged);
      activeNativeSeq = (nativeInfo && nativeInfo.seq) ? nativeInfo.seq : 0;
      activeTargetLandscape =
        nativeInfo && typeof nativeInfo.isLandscape === 'boolean'
          ? nativeInfo.isLandscape
          : next.isLandscape;
      activeNativeStartedAt = Date.now();
      nativeLockActive = !!(lastNativeManaged && activeNativeSeq);
    } else {
      if (nativeLockActive && Date.now() - activeNativeStartedAt < 1500) {
        lastState = next;
        notifySubscribers(next);
        try {
          if (global.__agThemeSync && typeof global.__agThemeSync.sync === 'function') {
            global.__agThemeSync.sync(true);
          }
        } catch (e) {}
        return;
      }
      if (source === 'resize') {
        var layoutChanged = next.layoutMode !== lastState.layoutMode;
        var orientChanged = next.isLandscape !== lastState.isLandscape;
        var deviceChanged = next.deviceClass !== lastState.deviceClass || next.shortViewport !== lastState.shortViewport;
        var bigWidthDelta = Math.abs(next.width - lastState.width) >= 60;
        var bigHeightDelta = Math.abs(next.height - lastState.height) >= 60;
        if (!layoutChanged && !orientChanged && !deviceChanged && !bigWidthDelta && !bigHeightDelta) {
          lastState = next;
          return;
        }
      }
    }

    captureCurrentScroll();
    lastState = next;
    rotating = true;

    clearEnterClasses();
    if (doc.documentElement) {
      doc.documentElement.classList.add('agy-rotating');
    }

    notifySubscribers(next);
    try {
      if (global.__agThemeSync && typeof global.__agThemeSync.sync === 'function') {
        global.__agThemeSync.sync(true);
      }
    } catch (e) {}

    var recentlyNative = (Date.now() - lastNativeTs) < 280 && lastNativeManaged;
    if (settleTimer) {
      global.clearTimeout(settleTimer);
      settleTimer = 0;
    }
    if (nativeRafId && typeof global.cancelAnimationFrame === 'function') {
      global.cancelAnimationFrame(nativeRafId);
      nativeRafId = 0;
    }

    if (recentlyNative && activeNativeSeq && typeof global.requestAnimationFrame === 'function') {
      var seq = activeNativeSeq;
      var targetLand =
        activeTargetLandscape !== null ? activeTargetLandscape : next.isLandscape;
      var startedAt = activeNativeStartedAt || Date.now();
      var paintFramesAfterSize = 0;
      var step = function () {
        if (seq !== activeNativeSeq) return;
        updateViewportVars();
        var w = Math.round(getViewportWidth());
        var h = Math.round(getViewportHeight());
        var ready =
          isLayoutSettledForTarget(w, h, targetLand) || Date.now() - startedAt >= 1300;
        if (ready) {
          paintFramesAfterSize++;
          if (paintFramesAfterSize >= 1) {
            nativeRafId = 0;
            finishTransition(true, seq);
            return;
          }
        }
        nativeRafId = global.requestAnimationFrame(step);
      };
      nativeRafId = global.requestAnimationFrame(step);
      return;
    }

    settleTimer = global.setTimeout(function () {
      global.requestAnimationFrame(function () {
        finishTransition(recentlyNative, activeNativeSeq);
      });
    }, source === 'native' ? 48 : 34);
  }

  // Initial viewport CSS vars.
  updateViewportVars();

  try {
    if (global.visualViewport) {
      global.visualViewport.addEventListener(
        'resize',
        function () {
          updateViewportVars();
          var nextVv = computeState();
          applyDeviceClasses(nextVv);
          if (
            nextVv.deviceClass !== lastState.deviceClass ||
            nextVv.shortViewport !== lastState.shortViewport ||
            nextVv.layoutMode !== lastState.layoutMode
          ) {
            lastState = nextVv;
            notifySubscribers(nextVv);
          }
        },
        { passive: true }
      );
    }
    global.addEventListener(
      'resize',
      function () {
        triggerOrientationTransition('resize', null);
      },
      { passive: true }
    );
    global.addEventListener(
      'orientationchange',
      function () {
        triggerOrientationTransition('orientationchange', null);
      },
      { passive: true }
    );
    if (global.matchMedia) {
      var mql = global.matchMedia('(max-width: 639.98px)');
      var onMqlChange = function () {
        triggerOrientationTransition('media', null);
      };
      if (mql.addEventListener) {
        mql.addEventListener('change', onMqlChange);
      } else if (mql.addListener) {
        mql.addListener(onMqlChange);
      }
    }
  } catch (e) {}

  var api = {
    getState: function () {
      var st = computeState();
      if (typeof global.__agyPagerGetPane === 'function') {
        st.pane = global.__agyPagerGetPane();
      }
      return st;
    },
    isMobileLayout: function () {
      return computeState().layoutMode === 'mobile';
    },
    subscribe: function (fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.push(fn);
      return function () {
        var idx = listeners.indexOf(fn);
        if (idx >= 0) listeners.splice(idx, 1);
      };
    },
    notify: function (info) {
      triggerOrientationTransition('native', info || null);
    }
  };

  global.__agyOrientation = api;
  global.__agOnOrientationChanged = function (info) {
    triggerOrientationTransition('native', info || null);
  };

  return api;
}
if (typeof module === 'object' && module && module.exports) {
  module.exports = { installViewport: installViewport };
}

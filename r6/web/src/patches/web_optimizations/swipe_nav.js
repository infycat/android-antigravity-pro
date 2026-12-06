/**
 * patches/web_optimizations/swipe_nav.js
 *
 * Live 200vw two-panel horizontal swipe pager for mobile layout:
 * - Left panel  (x = 0):      Live Task / Conversation list (i1b + Home header)
 * - Right panel (x = -100vw): Live Chat conversation (Outlet + Chat header)
 *
 * Both panels stay mounted side-by-side (zero unmount, zero remount, zero flash/refresh).
 * Tracks primary touch identifier so multi-touch mid-swipe never freezes the screen halfway,
 * and re-snaps cleanly across portrait <-> landscape rotations without stuck 200vw offsets.
 */
'use strict';

function installSwipeNav(global, doc, orientationApi) {
  var STORAGE_KEY = 'agy_last_cascade_id';
  var PANE_STORAGE_KEY = 'agy_last_pane';
  var MOBILE_BREAKPOINT = 640;
  var lastCascadeId = '';
  var lastPane = '';
  try {
    lastCascadeId = global.sessionStorage.getItem(STORAGE_KEY) || '';
    var savedPane = global.sessionStorage.getItem(PANE_STORAGE_KEY) || '';
    if (savedPane === 'home' || savedPane === 'chat') {
      lastPane = savedPane;
    }
  } catch (e) {}

  if (!lastPane) {
    var initPath = (global.location && global.location.pathname) || '/';
    lastPane = initPath === '/' ? 'home' : 'chat';
  }

  function syncRootPaneClass(pane) {
    try {
      if (doc.documentElement) {
        doc.documentElement.classList.toggle('agy-last-pane-home', pane === 'home');
      }
    } catch (e) {}
  }

  function persistPane(pane) {
    if (pane !== 'home' && pane !== 'chat') return;
    lastPane = pane;
    syncRootPaneClass(pane);
    try {
      global.sessionStorage.setItem(PANE_STORAGE_KEY, pane);
    } catch (e) {}
  }

  syncRootPaneClass(lastPane);

  try {
    var style = doc.createElement('style');
    style.setAttribute('data-agy', 'swipe-nav');
    style.textContent =
      '.agy-mobile-active-convo{' +
      'background-color:var(--sidebar-secondary,var(--muted)) !important;' +
      'border-radius:0.5rem;' +
      '}' +
      '.agy-pager-track{' +
      'transform:translate3d(-100vw,0,0);' +
      'will-change:transform;' +
      '}' +
      '.agy-pager-track.agy-pane-home,' +
      'html.agy-last-pane-home .agy-pager-track:not(.agy-pane-chat){' +
      'transform:translate3d(0,0,0);' +
      '}' +
      '.agy-pager-track.agy-pane-chat{' +
      'transform:translate3d(-100vw,0,0);' +
      '}' +
      'html.agy-rotating .agy-pager-track{' +
      'transition:none !important;' +
      'will-change:auto !important;' +
      '}' +
      '.agy-pager-track .animate-fade-in{' +
      'animation:none !important;' +
      '}' +
      'html.agy-swipe-dragging,html.agy-swipe-dragging body{' +
      'overflow-x:hidden !important;overscroll-behavior-x:none !important;' +
      '}' +
      '@media (max-width: 768px){' +
      '.max-w-4xl.px-8{padding-left:1rem !important;padding-right:1rem !important;}' +
      '.max-w-4xl.pt-8{padding-top:1rem !important;}' +
      '}' +
      'html.agy-phone .max-w-4xl.px-8{padding-left:0.875rem !important;padding-right:0.875rem !important;}' +
      'html.agy-phone .max-w-4xl.pt-8,html.agy-short-viewport .max-w-4xl.pt-8{padding-top:0.75rem !important;}';
    (doc.head || doc.documentElement).appendChild(style);
  } catch (e) {}

  function getRoot() {
    return doc.getElementById('root');
  }

  function getTrack() {
    return doc.querySelector('[data-agy-pager-track="1"]');
  }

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

  function isMobileLayout() {
    if (getTrack()) return true;
    if (orientationApi && typeof orientationApi.isMobileLayout === 'function') {
      return orientationApi.isMobileLayout();
    }
    if (isDesktopModeEnabled()) return false;
    var w = (doc.body && doc.body.clientWidth) || global.innerWidth || 0;
    return w > 0 && w < MOBILE_BREAKPOINT;
  }

  function extractCascadeIdFromLocation() {
    try {
      var path = global.location.pathname || '';
      var m = path.match(/^\/c\/([^/?#]+)/);
      if (m && m[1] && m[1] !== '_new') {
        return decodeURIComponent(m[1]).split('+')[0];
      }
      var params = new URLSearchParams(global.location.search || '');
      var cid = params.get('cascadeId') || params.get('focused');
      if (cid && cid !== '_new') return cid;
    } catch (e) {}
    return '';
  }

  function setLastCascadeId(id) {
    if (!id || id === '_new') return;
    if (lastCascadeId === id) return;
    lastCascadeId = id;
    try {
      global.sessionStorage.setItem(STORAGE_KEY, id);
    } catch (e) {}
  }

  function getCurrentPane() {
    var track = getTrack();
    if (!track) return 'initial-home';
    if (track.classList.contains('agy-pane-home')) return 'home';
    if (track.classList.contains('agy-pane-chat')) return 'chat';
    return lastPane === 'home' ? 'home' : 'chat';
  }

  var snapTimer = 0;
  function setPane(pane, animate) {
    var normalized = pane === 'home' ? 'home' : 'chat';
    persistPane(normalized);
    var track = getTrack();
    if (!track) return;
    if (snapTimer) {
      global.clearTimeout(snapTimer);
      snapTimer = 0;
    }
    var vw = (doc.body && doc.body.clientWidth) || global.innerWidth || 390;
    var targetPx = normalized === 'home' ? 0 : -vw;
    if (animate && !doc.documentElement.classList.contains('agy-rotating')) {
      track.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
      track.style.transform = 'translate3d(' + targetPx.toFixed(1) + 'px,0,0)';
      snapTimer = global.setTimeout(function () {
        snapTimer = 0;
        var t = getTrack();
        if (!t) return;
        t.classList.toggle('agy-pane-home', normalized === 'home');
        t.classList.toggle('agy-pane-chat', normalized === 'chat');
        t.style.transition = 'none';
        t.style.transform = '';
        doc.documentElement.classList.remove('agy-swipe-dragging');
        scheduleHighlightSync();
      }, 235);
    } else {
      track.classList.toggle('agy-pane-home', normalized === 'home');
      track.classList.toggle('agy-pane-chat', normalized === 'chat');
      track.style.transition = 'none';
      track.style.transform = '';
      doc.documentElement.classList.remove('agy-swipe-dragging');
      scheduleHighlightSync();
    }
  }

  // Expose to the patched mobile back button in fRb/A6b and orientation consumers.
  global.__agyPagerSetPane = setPane;
  global.__agyPagerGetPane = function () {
    return getTrack() ? getCurrentPane() : 'desktop';
  };

  function findRowById(container, id) {
    if (!id || !container) return null;
    var rows = container.querySelectorAll('[data-cascade-id]');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute('data-cascade-id') === id) return rows[i];
    }
    return null;
  }

  function resolveSelectedRow(container) {
    var scope = container || doc.querySelector('[data-agy-pager-home="1"]') || getRoot();
    if (!scope) return null;
    var activeId = extractCascadeIdFromLocation() || lastCascadeId;
    var row = findRowById(scope, activeId);
    if (row) return row;
    row = scope.querySelector('[data-cascade-id][data-selected="true"]');
    if (row) return row;
    return scope.querySelector('[data-cascade-id]');
  }

  var highlightRaf = 0;
  function syncActiveRowHighlight() {
    highlightRaf = 0;
    if (!isMobileLayout()) return;
    var scope = doc.querySelector('[data-agy-pager-home="1"]') || getRoot();
    if (!scope) return;
    var rows = scope.querySelectorAll('[data-cascade-id]');
    if (!rows.length) return;
    var active = resolveSelectedRow(scope);
    if (active) {
      var id = active.getAttribute('data-cascade-id');
      if (id && !lastCascadeId) setLastCascadeId(id);
    }
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] === active) {
        if (!rows[i].classList.contains('agy-mobile-active-convo')) {
          rows[i].classList.add('agy-mobile-active-convo');
        }
      } else if (rows[i].classList.contains('agy-mobile-active-convo')) {
        rows[i].classList.remove('agy-mobile-active-convo');
      }
    }
  }

  function scheduleHighlightSync() {
    if (highlightRaf) return;
    highlightRaf = global.requestAnimationFrame(syncActiveRowHighlight);
  }

  var prevPath = (global.location && global.location.pathname) || '';
  var initializedTrack = null;
  var pathWhenLeftMobile = '';

  function ensureTrackInitialized() {
    var track = getTrack();
    if (!track) {
      if (initializedTrack) {
        pathWhenLeftMobile = (global.location && global.location.pathname) || '/';
        initializedTrack = null;
      }
      return;
    }
    if (track === initializedTrack) return;
    initializedTrack = track;
    var path = (global.location && global.location.pathname) || '/';
    var targetPane = lastPane;
    if (pathWhenLeftMobile && path !== pathWhenLeftMobile) {
      targetPane = path === '/' ? 'home' : 'chat';
    } else if (!targetPane) {
      targetPane = path === '/' ? 'home' : 'chat';
    }
    pathWhenLeftMobile = '';
    setPane(targetPane, false);
  }

  function onLocationChange() {
    ensureTrackInitialized();
    var path = (global.location && global.location.pathname) || '';
    var id = extractCascadeIdFromLocation();
    if (id) setLastCascadeId(id);
    if (path !== prevPath) {
      prevPath = path;
      if (getTrack()) {
        // When navigating to a conversation or sidebar view while on Home pane, slide to Right pane.
        if (getCurrentPane() === 'home' && path !== '/') {
          setPane('chat', true);
        }
      } else {
        // Track target pane while navigating in desktop/landscape layout so rotating back to portrait lands cleanly.
        persistPane(path === '/' ? 'home' : 'chat');
      }
    }
    scheduleHighlightSync();
  }

  try {
    var origPush = global.history.pushState;
    if (typeof origPush === 'function') {
      global.history.pushState = function () {
        var r = origPush.apply(this, arguments);
        onLocationChange();
        return r;
      };
    }
    var origReplace = global.history.replaceState;
    if (typeof origReplace === 'function') {
      global.history.replaceState = function () {
        var r = origReplace.apply(this, arguments);
        onLocationChange();
        return r;
      };
    }
  } catch (e) {}

  global.addEventListener('popstate', onLocationChange);
  global.addEventListener('hashchange', onLocationChange);

  // Tapping any conversation row or top sidebar link (+ New Conversation / Automations / Customizations)
  // in the Left Home pane slides smoothly to the Right Content pane.
  doc.addEventListener(
    'click',
    function (e) {
      var target = e.target;
      if (!target || !target.closest) return;
      var homePane = target.closest('[data-agy-pager-home="1"]');
      if (!homePane) return;
      // Never slide away when tapping Settings or row action buttons.
      if (target.closest('[data-testid="settings-button"]')) return;
      var row = target.closest('[data-cascade-id]');
      if (row) {
        if (target.closest('button') && !target.closest('a')) return;
        var id = row.getAttribute('data-cascade-id');
        if (id) setLastCascadeId(id);
        if (getTrack() && getCurrentPane() === 'home') {
          global.requestAnimationFrame(function () {
            setPane('chat', true);
          });
        }
        return;
      }
      var link = target.closest('a[href],[data-testid="automations-button"]');
      if (link && getTrack() && getCurrentPane() === 'home') {
        global.requestAnimationFrame(function () {
          setPane('chat', true);
        });
      }
    },
    true
  );

  try {
    var mo = new MutationObserver(function () {
      ensureTrackInitialized();
      scheduleHighlightSync();
    });
    var startObserve = function () {
      var rootEl = getRoot() || doc.body;
      if (rootEl) {
        mo.observe(rootEl, { childList: true, subtree: true });
        onLocationChange();
      }
    };
    if (doc.readyState === 'loading') {
      doc.addEventListener('DOMContentLoaded', startObserve, { once: true });
    } else {
      startObserve();
    }
  } catch (e) {}

  function hasBlockingOverlay() {
    var selectors =
      '[role="dialog"],[role="alertdialog"],[aria-modal="true"],[data-vaul-drawer],[data-radix-popper-content-wrapper]';
    var nodes = doc.querySelectorAll(selectors);
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.offsetWidth > 0 && n.offsetHeight > 0) return true;
    }
    return false;
  }

  function isInteractiveOrScrollableTarget(target, dx) {
    var el = target;
    while (el && el !== doc.body && el !== doc.documentElement) {
      if (el.nodeType === 1) {
        var tag = el.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          el.isContentEditable ||
          el.getAttribute('role') === 'slider'
        ) {
          return true;
        }
        if (el.scrollWidth > el.clientWidth + 4) {
          var cs = global.getComputedStyle(el);
          var ox = cs && cs.overflowX;
          if (ox === 'auto' || ox === 'scroll') {
            if (dx > 0 && el.scrollLeft > 2) return true;
            if (dx < 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 2) return true;
            if (tag === 'PRE' || el.hasAttribute('data-md-table')) return true;
          }
        }
      }
      el = el.parentElement;
    }
    return false;
  }

  function findTouchById(touchList, id) {
    if (!touchList) return null;
    for (var i = 0; i < touchList.length; i++) {
      if (touchList[i].identifier === id) return touchList[i];
    }
    return null;
  }

  // Gesture state machine with primary touchId tracking (multi-touch safe).
  var state = null;

  function handleOrientationOrResize() {
    state = null;
    if (snapTimer) {
      global.clearTimeout(snapTimer);
      snapTimer = 0;
    }
    doc.documentElement.classList.remove('agy-swipe-dragging');
    var root = getRoot();
    if (root && root.style.transform) {
      root.style.transition = '';
      root.style.transform = '';
    }
    var track = getTrack();
    if (track) {
      var curPath = (global.location && global.location.pathname) || '/';
      var targetPane = lastPane;
      if (pathWhenLeftMobile && curPath !== pathWhenLeftMobile) {
        targetPane = curPath === '/' ? 'home' : 'chat';
      }
      pathWhenLeftMobile = '';
      initializedTrack = track;
      setPane(targetPane, false);
    } else if (initializedTrack) {
      pathWhenLeftMobile = (global.location && global.location.pathname) || '/';
      initializedTrack = null;
    }
  }

  if (orientationApi && typeof orientationApi.subscribe === 'function') {
    orientationApi.subscribe(handleOrientationOrResize);
  }
  global.addEventListener('resize', function () {
    var track = getTrack();
    if (track && (track.style.transform || snapTimer || state)) {
      handleOrientationOrResize();
    }
  }, { passive: true });

  doc.addEventListener(
    'touchstart',
    function (e) {
      // If a swipe is already in progress, ignore any additional fingers touching the screen!
      if (state && state.locked) return;
      state = null;
      if (!isMobileLayout()) return;
      if (!e.touches || e.touches.length !== 1) return;
      if (hasBlockingOverlay()) return;

      var pane = getCurrentPane();
      var t = e.touches[0];
      state = {
        touchId: t.identifier,
        pane: pane,
        startX: t.clientX,
        startY: t.clientY,
        lastX: t.clientX,
        startTime: Date.now(),
        target: e.target,
        locked: false,
        cancelled: false,
      };
    },
    { passive: true, capture: true }
  );

  doc.addEventListener(
    'touchmove',
    function (e) {
      if (!state || state.cancelled) return;
      var t = findTouchById(e.touches, state.touchId);
      if (!t) return;

      var dx = t.clientX - state.startX;
      var dy = t.clientY - state.startY;
      state.lastX = t.clientX;

      if (!state.locked) {
        var absX = Math.abs(dx);
        var absY = Math.abs(dy);
        if (absY > 12 && absY > absX * 0.9) {
          state.cancelled = true;
          return;
        }
        if (absX < 12) return;
        if (absX <= absY * 1.35) return;

        // Direction check:
        // - On Home / Initial-Home (left panel): only swipe LEFT (dx < 0) to open Chat.
        // - On Chat (right panel):               only swipe RIGHT (dx > 0) to return to Home.
        if ((state.pane === 'home' || state.pane === 'initial-home') && dx >= 0) {
          state.cancelled = true;
          return;
        }
        if (state.pane === 'chat' && dx <= 0) {
          state.cancelled = true;
          return;
        }
        if (isInteractiveOrScrollableTarget(state.target, dx)) {
          state.cancelled = true;
          return;
        }
        if (state.pane === 'initial-home' && !resolveSelectedRow(getRoot())) {
          state.cancelled = true;
          return;
        }

        state.locked = true;
        if (snapTimer) {
          global.clearTimeout(snapTimer);
          snapTimer = 0;
        }
        doc.documentElement.classList.add('agy-swipe-dragging');
        var trackStart = getTrack();
        if (trackStart) {
          trackStart.style.transition = 'none';
        }
      }

      if (e.cancelable) e.preventDefault();

      var vw = (doc.body && doc.body.clientWidth) || global.innerWidth || 390;
      var track = getTrack();
      if (track) {
        var baseX = state.pane === 'chat' ? -vw : 0;
        var nextX = Math.max(-vw, Math.min(0, baseX + dx));
        track.style.transform = 'translate3d(' + nextX.toFixed(1) + 'px,0,0)';
      } else {
        // Initial launch on "/" before any chat is mounted: gentle drag feedback on #root.
        var root = getRoot();
        if (root) {
          root.style.transition = 'none';
          root.style.transform =
            'translate3d(' + Math.max(-vw * 0.4, Math.min(0, dx * 0.5)).toFixed(1) + 'px,0,0)';
        }
      }
    },
    { passive: false, capture: true }
  );

  function finishSwipe(e) {
    if (!state) return;
    // Only finish when the primary finger lifts (or all fingers lift).
    var primaryEnded =
      !e ||
      !e.touches ||
      e.touches.length === 0 ||
      !!findTouchById(e.changedTouches, state.touchId);
    if (!primaryEnded) return;

    var s = state;
    state = null;
    if (!s.locked || s.cancelled) return;

    var vw = (doc.body && doc.body.clientWidth) || global.innerWidth || 390;
    var dx = s.lastX - s.startX;
    var dt = Math.max(1, Date.now() - s.startTime);
    var velocity = Math.abs(dx) / dt;
    var triggered =
      Math.abs(dx) >= vw * 0.22 || (Math.abs(dx) >= 36 && velocity >= 0.35);

    var track = getTrack();
    if (track) {
      if (s.pane === 'chat') {
        setPane(triggered && dx > 0 ? 'home' : 'chat', true);
      } else if (triggered && dx < 0) {
        // If we are still on "/" (initial launch) and have a selected conversation, open it too.
        if ((global.location && global.location.pathname) === '/') {
          var rowToOpen = resolveSelectedRow(doc.querySelector('[data-agy-pager-home="1"]'));
          if (rowToOpen) {
            var openId = rowToOpen.getAttribute('data-cascade-id');
            if (openId) setLastCascadeId(openId);
            var openTrigger = rowToOpen.querySelector('a,button') || rowToOpen;
            openTrigger.click();
          }
        }
        setPane('chat', true);
      } else {
        setPane('home', true);
      }
      return;
    }

    // Initial launch on "/" (no pager track yet): reset #root and open selected conversation.
    var root = getRoot();
    if (root) {
      root.style.transition = '';
      root.style.transform = '';
    }
    doc.documentElement.classList.remove('agy-swipe-dragging');
    if (triggered && dx < 0) {
      var row = resolveSelectedRow(getRoot());
      if (row) {
        var id = row.getAttribute('data-cascade-id');
        if (id) setLastCascadeId(id);
        var trigger = row.querySelector('a,button') || row;
        trigger.click();
      }
    }
  }

  doc.addEventListener('touchend', finishSwipe, { passive: true, capture: true });
  doc.addEventListener('touchcancel', finishSwipe, { passive: true, capture: true });
}

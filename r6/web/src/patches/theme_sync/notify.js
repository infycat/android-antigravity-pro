/**
 * patches/theme_sync/notify.js - push the resolved theme to native Android
 * and keep html/body/#root surface colors locked to the active theme token
 * (eliminating index.html #0b0e17 flashes during rotation and page switches).
 */
var surfaceStyleInstalled = false;
var lastSyncedBg = '';

function ensureSurfaceStyle() {
  if (surfaceStyleInstalled || !doc) return;
  surfaceStyleInstalled = true;
  try {
    if (!doc.querySelector('style[data-agy="theme-sync-surface"]')) {
      var st = doc.createElement('style');
      st.setAttribute('data-agy', 'theme-sync-surface');
      st.textContent =
        ':root,html.dark{--bg-main:#101010;}' +
        'html.light{--bg-main:#ffffff;}' +
        'html,body,#root{background-color:var(--bg-main);}' +
        'body.theme-dark,html.dark body.theme-dark,html.dark #root{background-color:var(--background,#101010);}' +
        'body.theme-light,html.light body.theme-light,html.light #root{background-color:var(--background,#ffffff);}' +
        '[data-testid^="mode-option-"]:is([data-state="checked"],[aria-checked="true"]){background:rgba(47,113,227,0.08)!important;border-color:rgba(47,113,227,0.38)!important;box-shadow:inset 0 0 0 1px rgba(47,113,227,0.12)!important;color:var(--foreground)!important;}[data-testid^="mode-option-"]:focus-visible{outline:2px solid #2F71E3;outline-offset:3px;}';
      (doc.head || doc.documentElement).appendChild(st);
    }
  } catch (e) { /* ignore */ }
}

var lastNativeSurfaceBg = '';

function pushSurfaceColorToNative(targetBg) {
  try {
    if (!targetBg || targetBg === lastNativeSurfaceBg) return;
    var br = window.Android;
    var tk = window.__AG_NATIVE_BRIDGE_TOKEN__;
    if (br && typeof br.setSurfaceColor === 'function' && tk) {
      br.setSurfaceColor(tk, targetBg);
      lastNativeSurfaceBg = targetBg;
    }
  } catch (e) { /* ignore */ }
}

function syncSurfaceBackground(theme) {
  try {
    var root = doc && doc.documentElement;
    if (!root) return;
    var isDark = (theme === 'dark');
    var liveBg = root.style.getPropertyValue('--background');
    if ((!liveBg || !liveBg.trim()) && typeof getComputedStyle === 'function') {
      liveBg = getComputedStyle(root).getPropertyValue('--background');
    }
    var targetBg = (liveBg && liveBg.trim()) ? liveBg.trim() : (isDark ? '#101010' : '#ffffff');
    if (targetBg !== lastSyncedBg) {
      lastSyncedBg = targetBg;
      root.style.setProperty('--bg-main', targetBg);
    }
    pushSurfaceColorToNative(targetBg);
  } catch (e) { /* ignore */ }
}

function notify(force) {
  ensureSurfaceStyle();
  var theme = resolveTheme();
  var changed = (theme !== state.last);
  if (!changed && !force) {
    syncSurfaceBackground(theme);
    return theme;
  }
  if (changed) {
    state.last = theme;
    state.notifications++;
  }
  try {
    var isDark = (theme === 'dark');
    doc.documentElement.classList.toggle('dark', isDark);
    doc.documentElement.classList.toggle('light', !isDark);
    doc.documentElement.style.colorScheme = theme;
    syncSurfaceBackground(theme);
  } catch (e) { /* ignore */ }
  if (changed) {
    try {
      if (window.Android) {
        state.hasAndroid = true;
        if (typeof window.Android.setThemeByUser === 'function') {
          window.Android.setThemeByUser(window.__AG_NATIVE_BRIDGE_TOKEN__, theme);
        } else if (typeof window.Android.setTheme === 'function') {
          window.Android.setTheme(window.__AG_NATIVE_BRIDGE_TOKEN__, theme);
        }
        if (typeof window.Android.onVisualThemeChanged === 'function') {
          window.Android.onVisualThemeChanged(window.__AG_NATIVE_BRIDGE_TOKEN__, theme);
        }
      }
    } catch (e) { /* never throw into JS */ }
  }
  return theme;
}

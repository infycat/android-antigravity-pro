import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '../..');
const VIEWPORT_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/viewport.js');
const SWIPE_NAV_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/swipe_nav.js');
const SETTINGS_UI_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/settings_ui.js');
const PRISM_SELECTOR_PATH = path.join(ROOT, 'web/src/patches/touch_model_menu/prism_model_selector.js');
const PATCH_MAIN_PATH = path.join(ROOT, 'web/patch_main.py');
const GENERATED_MAIN_PATH = path.join(ROOT, 'web/generated/main.js');

const { installViewport } = require(VIEWPORT_PATH);

function createMockDocEnv(width, height, desktopMode = false) {
  const attrs = new Map();
  const classes = new Set();
  const styles = new Map();
  const appended = [];
  const docListeners = {};
  const winListeners = {};
  const vvListeners = {};

  const docEl = {
    clientWidth: width,
    clientHeight: height,
    style: {
      setProperty(k, v) { styles.set(k, v); },
      getPropertyValue(k) { return styles.get(k) || ''; }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const next = force === undefined ? !classes.has(c) : !!force;
        if (next) classes.add(c);
        else classes.delete(c);
        return next;
      }
    },
    offsetHeight: height
  };

  const doc = {
    documentElement: docEl,
    body: { clientWidth: width, clientHeight: height },
    head: { appendChild(el) { appended.push(el); } },
    querySelector(sel) {
      if (sel === 'style[data-agy="orientation-transition"]') {
        return appended.find((el) => el.attrs['data-agy'] === 'orientation-transition') || null;
      }
      if (sel === 'style[data-agy="responsive-layout"]') {
        return appended.find((el) => el.attrs['data-agy'] === 'responsive-layout') || null;
      }
      return null;
    },
    querySelectorAll() { return []; },
    getElementById() { return null; },
    createElement(tag) {
      const elAttrs = {};
      return {
        tagName: tag.toUpperCase(),
        attrs: elAttrs,
        textContent: '',
        setAttribute(k, v) { elAttrs[k] = String(v); },
        getAttribute(k) { return elAttrs[k] ?? null; }
      };
    },
    addEventListener(ev, fn) {
      (docListeners[ev] = docListeners[ev] || []).push(fn);
    }
  };

  const visualViewport = {
    width,
    height,
    scale: 1,
    addEventListener(ev, fn) {
      (vvListeners[ev] = vvListeners[ev] || []).push(fn);
    }
  };

  const win = {
    innerWidth: width,
    innerHeight: height,
    visualViewport,
    location: { pathname: '/' },
    localStorage: {
      getItem(k) { return k === 'ag_desktop_mode' ? (desktopMode ? '1' : '0') : null; }
    },
    Android: {
      isDesktopMode() { return desktopMode; }
    },
    setTimeout,
    clearTimeout,
    requestAnimationFrame(fn) { return setTimeout(fn, 0); },
    cancelAnimationFrame(id) { clearTimeout(id); },
    addEventListener(ev, fn) {
      (winListeners[ev] = winListeners[ev] || []).push(fn);
    },
    CustomEvent: function (name, init) { return { type: name, detail: init && init.detail }; },
    dispatchEvent() {}
  };

  function setSize(nextW, nextH, nextDesktop = desktopMode) {
    desktopMode = nextDesktop;
    win.innerWidth = nextW;
    win.innerHeight = nextH;
    doc.body.clientWidth = nextW;
    doc.body.clientHeight = nextH;
    docEl.clientWidth = nextW;
    docEl.clientHeight = nextH;
    visualViewport.width = nextW;
    visualViewport.height = nextH;
  }

  return {
    win,
    doc,
    docEl,
    attrs,
    classes,
    styles,
    appended,
    setSize,
    fireResize() { (winListeners.resize || []).forEach((fn) => fn()); },
    fireVvResize() { (vvListeners.resize || []).forEach((fn) => fn()); }
  };
}

test('viewport.js classifies Xiaomi 11T portrait, landscape, tablet, desktop-mode, and short-viewport on <html>', () => {
  // 1. Xiaomi 11T portrait (393 x 873 dp)
  const env = createMockDocEnv(393, 873, false);
  const api = installViewport(env.win, env.doc);
  let st = api.getState();
  assert.equal(st.deviceClass, 'phone-portrait');
  assert.equal(st.isPhone, true);
  assert.equal(st.shortViewport, false);
  assert.equal(st.layoutMode, 'mobile');
  assert.equal(env.attrs.get('data-agy-device'), 'phone-portrait');
  assert.equal(env.classes.has('agy-device-phone-portrait'), true);
  assert.equal(env.classes.has('agy-phone'), true);
  assert.equal(env.classes.has('agy-short-viewport'), false);

  // 2. Rotate to Xiaomi 11T landscape (873 x 393 dp)
  env.setSize(873, 393, false);
  api.notify({ orientation: 'landscape', isLandscape: true, widthDp: 873, heightDp: 393, nativeManaged: false });
  st = api.getState();
  assert.equal(st.deviceClass, 'phone-landscape');
  assert.equal(st.isPhone, true);
  assert.equal(st.shortViewport, true);
  assert.equal(st.layoutMode, 'desktop');
  assert.equal(env.attrs.get('data-agy-device'), 'phone-landscape');
  assert.equal(env.classes.has('agy-device-phone-landscape'), true);
  assert.equal(env.classes.has('agy-device-phone-portrait'), false);
  assert.equal(env.classes.has('agy-phone'), true);
  assert.equal(env.classes.has('agy-short-viewport'), true);

  // 3. Portrait phone with virtual keyboard open shrinking visualViewport height < 520
  env.setSize(393, 420, false);
  env.fireVvResize();
  st = api.getState();
  assert.equal(st.deviceClass, 'phone-portrait');
  assert.equal(st.shortViewport, true);
  assert.equal(env.classes.has('agy-short-viewport'), true);

  // 4. Tablet portrait (800 x 1280) and landscape (1280 x 800)
  env.setSize(800, 1280, false);
  env.fireVvResize();
  st = api.getState();
  assert.equal(st.deviceClass, 'tablet');
  assert.equal(st.isPhone, false);
  assert.equal(st.shortViewport, false);
  assert.equal(st.layoutMode, 'desktop');
  assert.equal(env.attrs.get('data-agy-device'), 'tablet');
  assert.equal(env.classes.has('agy-device-tablet'), true);
  assert.equal(env.classes.has('agy-phone'), false);

  env.setSize(1280, 800, false);
  env.fireResize();
  st = api.getState();
  assert.equal(st.deviceClass, 'tablet');
  assert.equal(st.isPhone, false);
  assert.equal(st.shortViewport, false);

  // 5. Desktop Mode enabled on phone size forces tablet classification
  env.setSize(873, 393, true);
  env.fireVvResize();
  st = api.getState();
  assert.equal(st.deviceClass, 'tablet');
  assert.equal(st.isPhone, false);
  assert.equal(st.shortViewport, true);
  assert.equal(st.layoutMode, 'desktop');
});

test('viewport.js & swipe_nav.js inject WebView-110-safe responsive CSS for sidebar, Settings modal, and X header clearance', () => {
  const env = createMockDocEnv(873, 393, false);
  installViewport(env.win, env.doc);
  const respStyle = env.appended.find((el) => el.attrs['data-agy'] === 'responsive-layout');
  assert.ok(respStyle, 'responsive-layout style tag must be injected');
  const css = respStyle.textContent;

  assert.equal(/color-mix\(/i.test(css), false);
  assert.equal(/backdrop-filter/i.test(css), false);
  assert.equal(/\bblur\(/i.test(css), false);

  assert.ok(css.includes('html.agy-device-phone-landscape .settings-modal-backdrop'));
  assert.ok(css.includes('html.agy-device-phone-landscape .settings-modal-container'));
  assert.ok(css.includes('[data-agy-settings-header="1"]'));
  assert.ok(css.includes('.agy-settings-close-in-header'));
  assert.ok(css.includes('[data-agy-sidebar-top-spacer="1"]:empty'));
  assert.ok(css.includes('min-height:40px'));
  assert.equal(css.includes('height:6px'), false, 'docked top spacer must not collapse below titlebar');
  assert.ok(css.includes('[data-testid="sidebar-navigation-items"]'));
  assert.ok(css.includes('[data-testid="agy-sidebar-quota-rings"]'));
  assert.ok(css.includes('[data-testid="settings-sidebar"]'));
  assert.ok(css.includes('[data-agy-mobile-settings-root="1"]'));
  assert.ok(css.includes('.agy-settings-page-body'));
  assert.equal(css.includes('.agy-avatar-sub-ring-sm{padding:3px'), false, 'must keep 2px dark gap between avatar and halo ring');

  const prismSrc = fs.readFileSync(PRISM_SELECTOR_PATH, 'utf8');
  assert.equal(
    prismSrc.includes('.agy-prism-codex-card .agy-prism-star-marquee { display: none; }'),
    false,
    'must keep leftward moving starfield enabled on normal model reasoning slider'
  );

  const swipeSrc = fs.readFileSync(SWIPE_NAV_PATH, 'utf8');
  assert.ok(swipeSrc.includes('html.agy-phone .max-w-4xl.px-8'));
  assert.ok(swipeSrc.includes('html.agy-short-viewport .max-w-4xl.pt-8'));
});

test('settings_ui.js emits phone/short-viewport compact density classes and preserves 44px fallback props', () => {
  const settingsSrc = fs.readFileSync(SETTINGS_UI_PATH, 'utf8');
  assert.ok(settingsSrc.includes('html.agy-phone .agy-settings-row'));
  assert.ok(settingsSrc.includes('html.agy-short-viewport .agy-settings-toggle-wrap'));
  assert.ok(settingsSrc.includes('html.agy-phone .agy-settings-select-wrap'));
  assert.ok(settingsSrc.includes('html.agy-phone .agy-settings-action-target'));
  assert.ok(settingsSrc.includes('agy-native-row'));
  assert.ok(settingsSrc.includes('agy-native-section-toggle'));
});

test('patch_main.py & generated/main.js wire responsive sidebar/Settings layout and avatar-fixer W3b hook', () => {
  const py = fs.readFileSync(PATCH_MAIN_PATH, 'utf8');
  assert.ok(py.includes('_patch_responsive_layout'));
  assert.ok(py.includes('window.__agyGetVaultAvatar'));
  assert.ok(py.includes('window.__agyRehydrateUserAvatar'));
  assert.ok(py.includes('agy:avatar-cache-updated'));

  if (fs.existsSync(GENERATED_MAIN_PATH)) {
    const gen = fs.readFileSync(GENERATED_MAIN_PATH, 'utf8');
    for (const marker of [
      '/*agy-responsive-layout-v1*/',
      '__agyUseVpMeta',
      'data-agy-settings-header',
      'data-agy-settings-close',
      'agy-settings-close-in-header',
      'data-agy-settings-account-footer',
      'data-agy-mobile-settings-root',
      'data-agy-sidebar-nav',
      'data-agy-sidebar-footer',
      'data-agy-sidebar-top-spacer',
      'agy-settings-page-body',
      'agy-native-row',
      'agy-native-section-toggle',
      'window.__agyGetVaultAvatar',
      'window.__agyRehydrateUserAvatar',
      'agy:avatar-cache-updated'
    ]) {
      assert.ok(gen.includes(marker), `generated/main.js missing ${marker}`);
    }
  }
});

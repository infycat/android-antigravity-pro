/* Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '../..');
const SETTINGS_UI_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/settings_ui.js');
const SYSTEM_PROMPTS_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/system_prompts.js');
const USAGE_ANALYTICS_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/usage_analytics.js');
const PATCH_MAIN_PATH = path.join(ROOT, 'web/patch_main.py');

const { createSettingsUI } = require(SETTINGS_UI_PATH);

function createMockReact() {
  let stateSlots = [];
  let cursor = 0;
  let idSeq = 0;
  let activeRender = null;

  function createElement(type, props, ...children) {
    const flat = children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true);
    return { type, props: props || {}, children: flat };
  }

  function renderTree(fn, props) {
    activeRender = () => fn(props);
    cursor = 0;
    return resolveNode(fn(props));
  }

  function resolveNode(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(resolveNode);
    if (typeof node.type === 'function') {
      const next = node.type({ ...(node.props || {}), children: node.children });
      return resolveNode(next);
    }
    return {
      ...node,
      children: (node.children || []).map(resolveNode)
    };
  }

  function findAll(node, pred, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
      node.forEach((n) => findAll(n, pred, out));
      return out;
    }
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
        if (!(idx in stateSlots)) {
          stateSlots[idx] = typeof init === 'function' ? init() : init;
        }
        const set = (v) => {
          stateSlots[idx] = typeof v === 'function' ? v(stateSlots[idx]) : v;
        };
        return [stateSlots[idx], set];
      },
      useEffect() {},
      useRef(init) { return { current: init }; },
      useId() { return 'mock-id-' + (++idSeq); }
    },
    renderTree,
    findAll,
    reset() { stateSlots = []; cursor = 0; }
  };
}

test('SettingsUI renders all 6 shared components with accessibility, touch targets, and 392px wrapping', () => {
  const mock = createMockReact();
  const ui = createSettingsUI({ E: mock.E });

  let switched = null;
  let selectedOpt = null;
  const longCjk = '這是一個非常長的繁體中文設定列名稱測試用來驗證三百九十二像素窄螢幕不會發生水平溢出或裁切按鈕問題'.repeat(2);

  const tree = mock.renderTree(() => mock.E.createElement(
    'div',
    null,
    mock.E.createElement(ui.DetailSection, {
      title: 'Section Title',
      subtitle: 'Subtitle',
      collapsible: true,
      defaultCollapsed: false,
      count: 2,
      'data-testid': 'test-section'
    },
      mock.E.createElement(ui.SettingsRow, {
        label: longCjk,
        description: 'Long description ' + 'x'.repeat(100),
        rightElement: mock.E.createElement(ui.StatusBadge, { text: 'OK', tone: 'green', 'data-testid': 'test-badge' })
      }),
      mock.E.createElement(ui.ToggleRow, {
        label: 'Enable Rule',
        checked: true,
        'data-testid': 'test-toggle',
        onCheckedChange: (v) => { switched = v; }
      }),
      mock.E.createElement(ui.SettingsSelect, {
        value: 'model',
        'data-value': 'model',
        'data-testid': 'test-select',
        options: [{ value: 'model', label: 'Model' }, { value: 'global', label: 'Global' }],
        onSelect: (opt) => { selectedOpt = opt; }
      }),
      mock.E.createElement(ui.InlineEditor, {
        title: 'Editor',
        error: 'Validation error!',
        bytes: 210000,
        maxBytes: 262144,
        onSave: () => {},
        onCancel: () => {}
      })
    )
  ));

  const switchBtn = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'test-toggle')[0];
  assert.ok(switchBtn);
  assert.equal(switchBtn.props.role, 'switch');
  assert.equal(switchBtn.props['aria-checked'], true);
  assert.ok(switchBtn.props['aria-labelledby']);
  switchBtn.props.onClick();
  assert.equal(switched, false);

  const selectBtn = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'test-select')[0];
  assert.ok(selectBtn);
  assert.equal(selectBtn.type, 'button');
  assert.equal(selectBtn.props['data-value'], 'model');
  selectBtn.props.onClick();
  assert.equal(selectedOpt.value, 'global');

  const alertNodes = mock.findAll(tree, (n) => n.props && n.props.role === 'alert');
  assert.equal(alertNodes.length, 1);
  assert.equal(alertNodes[0].children[0], 'Validation error!');

  const expandedBtns = mock.findAll(tree, (n) => n.props && n.props['aria-expanded'] !== undefined && n.type === 'button');
  assert.ok(expandedBtns.some((b) => String(b.props.className || '').includes('min-h-[44px]')));

  const rowTexts = mock.findAll(tree, (n) => n.props && String(n.props.className || '').includes('min-w-0') && String(n.props.className || '').includes('break-words'));
  assert.ok(rowTexts.length >= 2);

  const badge = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'test-badge')[0];
  assert.equal(badge.props['data-tone'], 'green');
  assert.ok(String(badge.props.className).includes('truncate'));
});

test('SettingsUI wraps native IV, dV, aV, bV, $U, lJ when provided', () => {
  const mock = createMockReact();
  let capturedIVProps = null;
  let capturedDVProps = null;
  const FakeIV = (p) => { capturedIVProps = p; return mock.E.createElement('button', { 'data-testid': p['data-testid'], 'data-value': p['data-value'] }, p.value); };
  const FakeDV = (p) => { capturedDVProps = p; return mock.E.createElement('button', { role: 'switch', 'aria-checked': p.checked, 'data-testid': p['data-testid'] }); };
  const FakeAV = (p) => mock.E.createElement('div', { 'data-testid': p['data-testid'] }, p.label, p.rightElement);
  const FakeBV = (p) => mock.E.createElement('section', null, p.title, p.children);
  const FakeCard = (p) => mock.E.createElement('div', null, p.children);
  const FakeLJ = (p) => mock.E.createElement('button', p, p.children);

  const ui = createSettingsUI({ E: mock.E, IV: FakeIV, dV: FakeDV, aV: FakeAV, bV: FakeBV, $U: FakeCard, lJ: FakeLJ });
  mock.renderTree(() => mock.E.createElement(
    ui.DetailSection,
    { title: 'Native Wrap', collapsible: true, defaultCollapsed: false },
    mock.E.createElement(ui.SettingsSelect, {
      value: 'global',
      'data-value': 'global',
      'data-testid': 'agy-sysprompt-scope',
      options: [{ value: 'model', label: 'Model' }, { value: 'global', label: 'Global' }],
      displayResolver: (o) => o.label,
      onSelect: () => {}
    }),
    mock.E.createElement(ui.ToggleRow, {
      label: 'Global Rule',
      checked: true,
      'data-testid': 'agy-sysprompt-enabled',
      onCheckedChange: () => {}
    })
  ));

  assert.equal(capturedIVProps['data-testid'], 'agy-sysprompt-scope');
  assert.equal(capturedIVProps['data-value'], 'global');
  assert.equal(capturedIVProps.nativeOnMobile, false);
  assert.equal(capturedDVProps['data-testid'], 'agy-sysprompt-enabled');
  assert.equal(capturedDVProps.checked, true);
});

test('software WebView safety: zero backdrop-filter, blur(), h(\'select\', or type: \'date\', and 104px chart preserved', () => {
  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const settingsSrc = stripComments(fs.readFileSync(SETTINGS_UI_PATH, 'utf8'));
  const promptsSrc = stripComments(fs.readFileSync(SYSTEM_PROMPTS_PATH, 'utf8'));
  const usageSrc = stripComments(fs.readFileSync(USAGE_ANALYTICS_PATH, 'utf8'));

  for (const [name, src] of [['settings_ui.js', settingsSrc], ['system_prompts.js', promptsSrc], ['usage_analytics.js', usageSrc]]) {
    assert.equal(/backdrop-filter/i.test(src), false, `${name} must not use backdrop-filter`);
    assert.equal(/\bblur\(/i.test(src), false, `${name} must not use CSS blur()`);
  }
  assert.equal(usageSrc.includes("h('select'"), false);
  assert.equal(usageSrc.includes("type: 'date'"), false);
  assert.equal(usageSrc.includes("height: '104px'"), true);
});

test('patch_main.py passes full SettingsUI primitives and fixes ltd() + IV + aV + bV decorative chevron', () => {
  const py = fs.readFileSync(PATCH_MAIN_PATH, 'utf8');
  assert.ok(py.includes('renderSystemPrompts({E,YU,bV,$U,aV,dV,lJ,IV,JV,rx,__agyBadge,Select:IV})'));
  assert.ok(py.includes('window.__agyUsageAnalytics.render({E,active:a,Select:IV,YU,bV,$U,aV,dV,lJ,IV,JV,rx,__agyBadge})'));
  assert.ok(py.includes('window.__agyEnvSettings.render({E,YU,bV,$U,aV,dV,lJ,IV,JV,rx,__agyBadge,callNativeAsync:__agyCallNativeAsync})'));
  assert.ok(py.includes('_patch_m2_settings_ui'));
  assert.ok(py.includes('"data-value":__dv'));
  assert.ok(py.includes('flex-1 min-w-0 flex flex-col gap-0.5'));
  assert.ok(py.includes('min-h-[44px]'));
  assert.ok(py.includes('px-0.5'));
  assert.ok(py.includes('style:{minHeight:"44px"}'));
  assert.ok(py.includes('inline-flex items-center justify-center w-6 h-6 shrink-0 overflow-hidden'));
  assert.ok(py.includes('project-header-actions'));
});

test('zh-Hant / zh-Hans / en i18n switching works via __agI18n', () => {
  const prevWindow = globalThis.window;
  let lang = 'en';
  globalThis.window = {
    __agI18n: {
      getLang: () => lang,
      t: (en, zh) => (lang === 'en' ? en : (lang === 'zh-Hans' ? zh.replace('儲存', '保存').replace('規則', '规则') : zh))
    }
  };
  try {
    const mock = createMockReact();
    const ui = createSettingsUI({ E: mock.E });
    const enTree = mock.renderTree(() => mock.E.createElement(ui.InlineEditor, { bytes: 100, onSave: () => {}, onCancel: () => {} }));
    assert.ok(JSON.stringify(enTree).includes('Save Rules'));

    lang = 'zh-Hant';
    mock.reset();
    const hantTree = mock.renderTree(() => mock.E.createElement(ui.InlineEditor, { bytes: 100, onSave: () => {}, onCancel: () => {} }));
    assert.ok(JSON.stringify(hantTree).includes('儲存規則'));

    lang = 'zh-Hans';
    mock.reset();
    const hansTree = mock.renderTree(() => mock.E.createElement(ui.InlineEditor, { bytes: 100, onSave: () => {}, onCancel: () => {} }));
    assert.ok(JSON.stringify(hansTree).includes('保存规则'));
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('createSettingsUI caches component bundle and all 8 component identities across fresh deps wrappers', () => {
  const mock1 = createMockReact();
  const mock2 = createMockReact();
  const FakeIV1 = (p) => mock1.E.createElement('button', p);
  const FakeIV2 = (p) => mock1.E.createElement('button', p);
  const FakeBV = (p) => mock1.E.createElement('section', p);

  const ui1 = createSettingsUI({ E: mock1.E, IV: FakeIV1, bV: FakeBV });
  const ui2 = createSettingsUI({ E: mock1.E, IV: FakeIV1, bV: FakeBV });
  const uiAlias = createSettingsUI({ E: mock1.E, Select: FakeIV1, bV: FakeBV });

  assert.equal(ui2, ui1);
  assert.equal(uiAlias, ui1);
  const componentKeys = [
    'SettingsSelect',
    'SettingsRow',
    'ToggleRow',
    'InlineEditor',
    'StatusBadge',
    'DetailSection',
    'CardContainer',
    'ActionButton'
  ];
  for (const k of componentKeys) {
    assert.equal(typeof ui1[k], 'function');
    assert.equal(ui2[k], ui1[k], `Expected ${k} identity preserved across fresh deps wrapper`);
    assert.equal(uiAlias[k], ui1[k], `Expected ${k} identity preserved across Select alias`);
  }

  const uiDiffIV = createSettingsUI({ E: mock1.E, IV: FakeIV2, bV: FakeBV });
  assert.notEqual(uiDiffIV, ui1);
  assert.notEqual(uiDiffIV.SettingsSelect, ui1.SettingsSelect);

  const uiDiffE = createSettingsUI({ E: mock2.E, IV: FakeIV1, bV: FakeBV });
  assert.notEqual(uiDiffE, ui1);
  assert.notEqual(uiDiffE.InlineEditor, ui1.InlineEditor);
});

test('ActionButton Node fallback preserves minHeight 44px, merges className/style, and omits variant/children props', () => {
  const mock = createMockReact();
  const ui = createSettingsUI({ E: mock.E });
  const tree = mock.renderTree(() => mock.E.createElement(
    ui.ActionButton,
    {
      variant: 'primary',
      className: 'custom-btn-cls',
      style: { color: 'red' },
      'data-testid': 'fallback-action-btn'
    },
    'Save'
  ));
  const btn = mock.findAll(tree, (n) => n.type === 'button' && n.props['data-testid'] === 'fallback-action-btn')[0];
  assert.ok(btn);
  assert.equal(btn.props.style.minHeight, '44px');
  assert.equal(btn.props.style.color, 'red');
  assert.ok(String(btn.props.className).includes('custom-btn-cls'));
  assert.ok(String(btn.props.className).includes('bg-primary'));
  assert.ok(String(btn.props.className).includes('min-h-[44px]'));
  assert.equal('variant' in btn.props, false);
  assert.equal('children' in btn.props, false);
  assert.deepEqual(btn.children, ['Save']);
});

test('DetailSection with native bV and data-testid adds min-w-0 wrapper without overflow-hidden (§4 F)', () => {
  const mock = createMockReact();
  const FakeBV = (p) => mock.E.createElement('section', null, p.title, p.children);
  const ui = createSettingsUI({ E: mock.E, bV: FakeBV });
  const tree = mock.renderTree(() => mock.E.createElement(
    ui.DetailSection,
    { title: 'Portability', className: 'extra-cls', 'data-testid': 'agy-sysprompt-portability-section' },
    mock.E.createElement('span', null, 'body')
  ));
  const wrapper = mock.findAll(tree, (n) => n.type === 'div' && n.props['data-testid'] === 'agy-sysprompt-portability-section')[0];
  assert.ok(wrapper);
  assert.ok(String(wrapper.props.className).includes('min-w-0'));
  assert.equal(String(wrapper.props.className).includes('overflow-hidden'), false);
  assert.ok(String(wrapper.props.className).includes('extra-cls'));
});

test('site-wide WebView 110 CSS scan: zero semantic opacity classes and zero color-mix() across patches & patch_main.py', () => {
  const patchesDir = path.join(ROOT, 'web/src/patches');
  const files = [PATCH_MAIN_PATH];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) files.push(full);
    }
  };
  walk(patchesDir);

  const semanticOpacityRe = /\b(?:bg-(?:success|warning|error|primary)\/\d+|border-(?:error|warning|success)\/\d+)/g;
  const colorMixRe = /color-mix\(/gi;
  const violations = [];

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const m1 = src.match(semanticOpacityRe);
    const m2 = src.match(colorMixRe);
    if (m1) violations.push(`${path.relative(ROOT, file)}: ${m1.join(', ')}`);
    if (m2) violations.push(`${path.relative(ROOT, file)}: ${m2.join(', ')}`);
  }
  assert.deepEqual(violations, [], `Found Chrome 110 unsafe CSS: ${violations.join(' | ')}`);
});

test('WebView 110 safe semantic badges/banners use rgba() without color-mix() and StatusBadge uses rounded-md', () => {
  const mock = createMockReact();
  const appended = [];
  const prevDoc = globalThis.document;
  globalThis.document = {
    head: { appendChild: (el) => appended.push(el) },
    getElementById: () => null,
    createElement: (tag) => ({ tag, id: '', textContent: '' })
  };

  try {
    const ui = createSettingsUI({ E: mock.E });
    assert.equal(appended.length, 1);
    const cssText = appended[0].textContent;
    assert.equal(/color-mix/i.test(cssText), false, 'Injected CSS must never rely on color-mix()');
    for (const cls of ['.agy-badge-green', '.agy-badge-orange', '.agy-badge-red', '.agy-badge-blue', '.agy-badge-neutral', '.agy-banner-warning', '.agy-banner-subtle', '.agy-bg-accent-subtle', '.agy-hover-red:hover', '.agy-wb-btn-accent', '.agy-sidebar-wb-btn']) {
      assert.ok(cssText.includes(cls), `Missing CSS rule ${cls}`);
    }
    assert.ok(cssText.includes('rgba(34, 197, 94, 0.12)'));
    assert.ok(cssText.includes('rgba(245, 158, 11, 0.12)'));
    assert.ok(cssText.includes('rgba(239, 68, 68, 0.12)'));
    assert.ok(cssText.includes('.dark .agy-badge-green'));
    assert.ok(cssText.includes('html.dark .agy-badge-orange'));

    const tree = mock.renderTree(() => mock.E.createElement(
      'div',
      null,
      mock.E.createElement(ui.StatusBadge, { text: 'OK', tone: 'green', 'data-testid': 'b-green' }),
      mock.E.createElement(ui.StatusBadge, { text: 'Warn', tone: 'orange', 'data-testid': 'b-orange' }),
      mock.E.createElement(ui.StatusBadge, { text: 'Err', tone: 'red', 'data-testid': 'b-red' }),
      mock.E.createElement(ui.StatusBadge, { text: 'Idle', tone: 'neutral', 'data-testid': 'b-neutral' }),
      mock.E.createElement(ui.ActionButton, { variant: 'accent', 'data-testid': 'b-accent' }, 'Resume')
    ));

    for (const [tid, expectedCls] of [['b-green', 'agy-badge-green'], ['b-orange', 'agy-badge-orange'], ['b-red', 'agy-badge-red'], ['b-neutral', 'agy-badge-neutral']]) {
      const node = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === tid)[0];
      assert.ok(String(node.props.className).includes(expectedCls));
      assert.ok(String(node.props.className).includes('rounded-md'));
      assert.equal(String(node.props.className).includes('rounded-full'), false);
      assert.equal(/bg-(?:success|warning|error)\//.test(node.props.className), false);
    }

    const accentBtn = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'b-accent')[0];
    assert.ok(String(accentBtn.props.className).includes('agy-wb-btn-accent'));
    assert.ok(String(accentBtn.props.className).includes('rounded-lg'));
    assert.equal(String(accentBtn.props.className).includes('bg-primary'), false);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '../..');
const PRISM_PATH = path.join(ROOT, 'web/src/patches/touch_model_menu/prism_model_selector.js');

function loadPrismApi() {
  const src = fs.readFileSync(PRISM_PATH, 'utf8');
  const win = {
    addEventListener() {},
    removeEventListener() {}
  };
  win.window = win;
  const ctx = vm.createContext({
    window: win,
    Math,
    Number,
    String,
    Array,
    Object,
    Boolean
  });
  vm.runInContext(src, ctx, { filename: 'prism_model_selector.js' });
  return { src, api: win.__agyPrismModelSelector };
}

test('nearestNotchIndex snaps freely dragged positions to closest notch and clamps bounds', () => {
  const { api } = loadPrismApi();
  assert.equal(api.nearestNotchIndex(0, 4), 0);
  assert.equal(api.nearestNotchIndex(-0.5, 4), 0);
  assert.equal(api.nearestNotchIndex(0.16, 4), 0);
  assert.equal(api.nearestNotchIndex(0.17, 4), 1);
  assert.equal(api.nearestNotchIndex(0.49, 4), 1);
  assert.equal(api.nearestNotchIndex(0.51, 4), 2);
  assert.equal(api.nearestNotchIndex(0.83, 4), 2);
  assert.equal(api.nearestNotchIndex(0.84, 4), 3);
  assert.equal(api.nearestNotchIndex(1.5, 4), 3);
  assert.equal(api.nearestNotchIndex(0.5, 1), 0);
  assert.equal(api.nearestNotchIndex(0.49, 2), 0);
  assert.equal(api.nearestNotchIndex(0.51, 2), 1);
  assert.equal(api.nearestNotchIndex(0.62, 5), 2);
});

test('hysteresisTargetIndex has zero oscillation across midpoint jitter between Medium (1) and High (2)', () => {
  const { api } = loadPrismApi();
  // With 4 notches (0, 1/3, 2/3, 1), midpoint between idx 1 (1/3) and idx 2 (2/3) is 0.5.
  // Deadband 0.08 keeps threshold at (1 + 0.58) / 3 = 0.5267 going up, and (2 - 0.58) / 3 = 0.4733 going down.
  let cur = 1;
  const jitterSamples = [
    0.45, 0.50, 0.52, 0.48, 0.51, 0.49, 0.525, 0.475, 0.50, 0.51,
    0.49, 0.52, 0.48, 0.50, 0.515, 0.485, 0.50, 0.52, 0.49, 0.50
  ];
  const transitions = [];
  for (const p of jitterSamples) {
    const next = api.hysteresisTargetIndex(cur, p, 4);
    if (next !== cur) {
      transitions.push(`${cur}->${next}@${p}`);
      cur = next;
    }
  }
  assert.equal(transitions.length, 0, `unexpected midpoint oscillation: ${transitions.join(', ')}`);
  assert.equal(cur, 1);

  // Pushing past upper threshold switches cleanly to 2 and stays stable back through midpoint 0.5.
  cur = api.hysteresisTargetIndex(cur, 0.53, 4);
  assert.equal(cur, 2);
  for (const p of [0.51, 0.50, 0.48]) {
    cur = api.hysteresisTargetIndex(cur, p, 4);
    assert.equal(cur, 2);
  }
  // Pulling below lower threshold switches cleanly back to 1.
  cur = api.hysteresisTargetIndex(cur, 0.47, 4);
  assert.equal(cur, 1);
});

test('prism_model_selector.js allows free drag without resistantVisualPct clamping or overlapping 1/3 thresholds', () => {
  const { src } = loadPrismApi();
  assert.equal(src.includes('resistantVisualPct'), false);
  assert.equal(src.includes('detentTargetIndex'), false);
  assert.equal(src.includes('onLostPointerCapture: onPointerEnd'), true);
});

test('isKnobHit separates grabbing the knob from direct track taps', () => {
  const { api } = loadPrismApi();
  // rect left=100, width=260, height=24 -> pad=12, usable=236; 4 notches => stepPx=78.67, hitRadius~22
  const rect = { left: 100, width: 260, height: 24 };
  // knob at index 0 (x = 112)
  assert.equal(api.isKnobHit(112, rect, 0, 4), true);
  assert.equal(api.isKnobHit(130, rect, 0, 4), true);
  assert.equal(api.isKnobHit(185, rect, 0, 4), false); // tapping near index 1
  // knob at index 2 (x = 112 + 236 * (2/3) = 269.3)
  assert.equal(api.isKnobHit(269, rect, 2 / 3, 4), true);
  assert.equal(api.isKnobHit(191, rect, 2 / 3, 4), false); // tapping near index 1
});

test('star marquee uses full track width CSS var instead of fill-relative 200% and registers window release safety', () => {
  const { src } = loadPrismApi();
  assert.equal(src.includes('width: calc(var(--agy-track-w, 268px) * 2);'), true);
  assert.equal(src.includes("width: 200%"), false);
  assert.equal(src.includes("window.addEventListener('pointerup'"), true);
  assert.equal(src.includes("window.addEventListener('pointercancel'"), true);
});

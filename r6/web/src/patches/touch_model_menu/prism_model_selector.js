/**
 * patches/touch_model_menu/prism_model_selector.js
 *
 * Obsidian Prism + Codex-style 2-step Model Selector UI:
 *   1. Provider SVG logos (Gemini, Claude, OpenAI, Orchestrator) left of model names.
 *   2. Compact 2-step Effort Slider Card <-> Clean Model List flow for normal models.
 *   3. Dual Architect + Engineer Orchestrator View with independent starry resistance sliders
 *      and per-role model pickers.
 *   4. Continuous right-to-left 2-layer parallax starfield + smooth free-drag nearest-notch snap slider.
 *
 * Exports window.__agyPrismModelSelector:
 *   - ensureStyles()
 *   - renderModelBadge({ E, label, baseName, isOrchestrator, isSelected, disabled })
 *   - renderModelSelectorShell(opts)
 *   - renderEffortDeck() -> null (legacy compatibility stub)
 */
function __agyInitPrismModelSelector() {
  'use strict';

  if (typeof window === 'undefined') {
    return;
  }

  var STYLE_ID = 'ag-prism-model-selector-css';
  var cachedStyleEl = null;

  function t(en, zh) {
    try {
      if (window.__agI18n && typeof window.__agI18n.t === 'function') {
        return window.__agI18n.t(en, zh);
      }
    } catch (_) {}
    return en;
  }

  var EFFORT_EN_MAP = {
    off: 'Off',
    minimal: 'Minimal',
    low: 'Low',
    medium: 'Medium',
    med: 'Medium',
    high: 'High',
    xhigh: 'Extra High',
    extra: 'Extra High',
    'extra high': 'Extra High',
    max: 'Max'
  };

  var EFFORT_ZH_MAP = {
    off: '關閉',
    minimal: '極簡',
    low: '低',
    medium: '中',
    med: '中',
    high: '高',
    xhigh: '極高',
    extra: '極高',
    'extra high': '極高',
    max: '最高'
  };

  // Deterministic 14-star constellation tile (mirrored across 2x 50% tiles for seamless R->L scroll)
  var STAR_TILE_FAST = [
    { x: 6, y: 24, s: 2.2, o: 0.92 },
    { x: 15, y: 68, s: 1.6, o: 0.65 },
    { x: 24, y: 38, s: 2.6, o: 0.96 },
    { x: 33, y: 74, s: 1.8, o: 0.72 },
    { x: 43, y: 22, s: 2.0, o: 0.86 },
    { x: 52, y: 56, s: 2.8, o: 0.98 },
    { x: 62, y: 30, s: 1.6, o: 0.68 },
    { x: 71, y: 70, s: 2.4, o: 0.90 },
    { x: 81, y: 42, s: 2.0, o: 0.84 },
    { x: 91, y: 24, s: 2.5, o: 0.94 },
    { x: 96, y: 64, s: 1.6, o: 0.74 }
  ];

  var STAR_TILE_SLOW = [
    { x: 9, y: 50, s: 1.5, o: 0.50 },
    { x: 20, y: 22, s: 1.8, o: 0.58 },
    { x: 37, y: 58, s: 1.4, o: 0.46 },
    { x: 48, y: 32, s: 2.0, o: 0.62 },
    { x: 66, y: 76, s: 1.5, o: 0.52 },
    { x: 76, y: 26, s: 1.8, o: 0.56 },
    { x: 87, y: 60, s: 1.4, o: 0.48 }
  ];

  var PRISM_CSS = [
    ':root {',
    '  --agy-prism-card-bg: rgba(255, 255, 255, 0.04);',
    '  --agy-prism-card-border: rgba(148, 163, 184, 0.18);',
    '  --agy-prism-card-hover: rgba(255, 255, 255, 0.08);',
    '  --agy-prism-fg: #F4F4F5;',
    '  --agy-prism-muted: #A1A1AA;',
    '  --agy-prism-track-bg: rgba(148, 163, 184, 0.16);',
    '  --agy-prism-track-border: rgba(255, 255, 255, 0.10);',
    '  --agy-prism-track-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.42);',
    '  --agy-prism-fill-bg: linear-gradient(90deg, #1E40AF 0%, #2563EB 44%, #3B82F6 78%, #60A5FA 100%);',
    '  --agy-prism-fill-glow: 0 0 16px rgba(59, 130, 246, 0.42);',
    '  --agy-prism-knob-bg: #FFFFFF;',
    '  --agy-prism-knob-shadow: 0 2px 8px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.35);',
    '  --agy-prism-dot: rgba(255, 255, 255, 0.28);',
    '  --agy-prism-dot-on: rgba(255, 255, 255, 0.85);',
    '  --agy-prism-pill-bg: rgba(59, 130, 246, 0.16);',
    '  --agy-prism-pill-fg: #93C5FD;',
    '  --agy-prism-pill-bd: rgba(96, 165, 250, 0.34);',
    '  --agy-prism-role-arch-bg: rgba(226, 179, 84, 0.14);',
    '  --agy-prism-role-arch-fg: #FDE68A;',
    '  --agy-prism-role-arch-bd: rgba(226, 179, 84, 0.36);',
    '  --agy-prism-role-eng-bg: rgba(56, 189, 248, 0.14);',
    '  --agy-prism-role-eng-fg: #7DD3FC;',
    '  --agy-prism-role-eng-bd: rgba(56, 189, 248, 0.36);',
    '}',
    '@media (prefers-color-scheme: light) {',
    '  :root:not(.dark):not([data-theme="dark"]):not([data-ag-cs-theme="dark"]) {',
    '    --agy-prism-card-bg: rgba(15, 23, 42, 0.032);',
    '    --agy-prism-card-border: rgba(15, 23, 42, 0.12);',
    '    --agy-prism-card-hover: rgba(15, 23, 42, 0.065);',
    '    --agy-prism-fg: #0F172A;',
    '    --agy-prism-muted: #64748B;',
    '    --agy-prism-track-bg: rgba(15, 23, 42, 0.09);',
    '    --agy-prism-track-border: rgba(15, 23, 42, 0.10);',
    '    --agy-prism-track-shadow: inset 0 1px 3px rgba(15, 23, 42, 0.14);',
    '    --agy-prism-fill-bg: linear-gradient(90deg, #1D4ED8 0%, #2563EB 52%, #3B82F6 100%);',
    '    --agy-prism-fill-glow: 0 2px 10px rgba(37, 99, 235, 0.30);',
    '    --agy-prism-knob-bg: #FFFFFF;',
    '    --agy-prism-knob-shadow: 0 1px 6px rgba(15, 23, 42, 0.28), 0 0 0 1px rgba(15, 23, 42, 0.10);',
    '    --agy-prism-dot: rgba(15, 23, 42, 0.24);',
    '    --agy-prism-dot-on: rgba(255, 255, 255, 0.88);',
    '    --agy-prism-pill-bg: rgba(37, 99, 235, 0.10);',
    '    --agy-prism-pill-fg: #1D4ED8;',
    '    --agy-prism-pill-bd: rgba(37, 99, 235, 0.26);',
    '    --agy-prism-role-arch-bg: rgba(180, 83, 9, 0.10);',
    '    --agy-prism-role-arch-fg: #92400E;',
    '    --agy-prism-role-arch-bd: rgba(180, 83, 9, 0.28);',
    '    --agy-prism-role-eng-bg: rgba(2, 132, 199, 0.10);',
    '    --agy-prism-role-eng-fg: #0369A1;',
    '    --agy-prism-role-eng-bd: rgba(2, 132, 199, 0.28);',
    '  }',
    '}',
    'html.light, body.light, body.theme-light, .light, [data-theme="light"], [data-ag-cs-theme="light"] {',
    '  --agy-prism-card-bg: rgba(15, 23, 42, 0.032);',
    '  --agy-prism-card-border: rgba(15, 23, 42, 0.12);',
    '  --agy-prism-card-hover: rgba(15, 23, 42, 0.065);',
    '  --agy-prism-fg: #0F172A;',
    '  --agy-prism-muted: #64748B;',
    '  --agy-prism-track-bg: rgba(15, 23, 42, 0.09);',
    '  --agy-prism-track-border: rgba(15, 23, 42, 0.10);',
    '  --agy-prism-track-shadow: inset 0 1px 3px rgba(15, 23, 42, 0.14);',
    '  --agy-prism-fill-bg: linear-gradient(90deg, #1D4ED8 0%, #2563EB 52%, #3B82F6 100%);',
    '  --agy-prism-fill-glow: 0 2px 10px rgba(37, 99, 235, 0.30);',
    '  --agy-prism-knob-bg: #FFFFFF;',
    '  --agy-prism-knob-shadow: 0 1px 6px rgba(15, 23, 42, 0.28), 0 0 0 1px rgba(15, 23, 42, 0.10);',
    '  --agy-prism-dot: rgba(15, 23, 42, 0.24);',
    '  --agy-prism-dot-on: rgba(255, 255, 255, 0.88);',
    '  --agy-prism-pill-bg: rgba(37, 99, 235, 0.10);',
    '  --agy-prism-pill-fg: #1D4ED8;',
    '  --agy-prism-pill-bd: rgba(37, 99, 235, 0.26);',
    '  --agy-prism-role-arch-bg: rgba(180, 83, 9, 0.10);',
    '  --agy-prism-role-arch-fg: #92400E;',
    '  --agy-prism-role-arch-bd: rgba(180, 83, 9, 0.28);',
    '  --agy-prism-role-eng-bg: rgba(2, 132, 199, 0.10);',
    '  --agy-prism-role-eng-fg: #0369A1;',
    '  --agy-prism-role-eng-bd: rgba(2, 132, 199, 0.28);',
    '}',

    /* Provider SVG icons */
    '.agy-prism-provider-icon {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  flex-shrink: 0;',
    '  width: 18px;',
    '  height: 18px;',
    '  user-select: none;',
    '  -webkit-user-select: none;',
    '}',
    '.agy-prism-provider-icon.is-lg { width: 22px; height: 22px; }',
    '.agy-prism-provider-icon[data-disabled="true"] { opacity: 0.42; filter: grayscale(0.6); }',

    /* Shell layout */
    '.agy-prism-shell {',
    '  display: flex;',
    '  flex-direction: column;',
    '  min-height: 0;',
    '  flex: 1 1 auto;',
    '  user-select: none;',
    '  -webkit-user-select: none;',
    '  -webkit-tap-highlight-color: transparent;',
    '}',
    '.agy-prism-topbar {',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: space-between;',
    '  gap: 8px;',
    '  padding: 2px 6px 8px;',
    '  flex-shrink: 0;',
    '}',
    '.agy-prism-back-btn {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  gap: 4px;',
    '  min-height: 30px;',
    '  padding: 4px 8px 4px 4px;',
    '  border-radius: 8px;',
    '  border: none;',
    '  background: transparent;',
    '  color: var(--agy-prism-fg);',
    '  font-size: 13px;',
    '  font-weight: 600;',
    '  cursor: pointer;',
    '}',
    '.agy-prism-back-btn:hover, .agy-prism-back-btn:active { background: var(--agy-prism-card-hover); }',
    '.agy-prism-icon-btn {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  width: 30px;',
    '  height: 30px;',
    '  border-radius: 8px;',
    '  border: none;',
    '  background: transparent;',
    '  color: var(--agy-prism-muted);',
    '  cursor: pointer;',
    '  flex-shrink: 0;',
    '}',
    '.agy-prism-icon-btn:hover, .agy-prism-icon-btn:active { background: var(--agy-prism-card-hover); color: var(--agy-prism-fg); }',
    '.agy-prism-icon-btn:disabled { opacity: 0.45; }',

    /* Codex Effort Card */
    '.agy-prism-codex-card {',
    '  display: flex;',
    '  flex-direction: column;',
    '  gap: 12px;',
    '  padding: 6px 8px 10px;',
    '}',
    '.agy-prism-codex-head {',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: space-between;',
    '  gap: 10px;',
    '  min-height: 44px;',
    '}',
    '.agy-prism-codex-center {',
    '  display: flex;',
    '  flex-direction: column;',
    '  align-items: center;',
    '  justify-content: center;',
    '  min-width: 0;',
    '  flex: 1 1 auto;',
    '  gap: 2px;',
    '}',
    '.agy-prism-codex-effort {',
    '  font-size: 18px;',
    '  font-weight: 700;',
    '  line-height: 1.2;',
    '  color: #60A5FA;',
    '  letter-spacing: -0.01em;',
    '}',
    'html.light .agy-prism-codex-effort, body.light .agy-prism-codex-effort, [data-theme="light"] .agy-prism-codex-effort { color: #1D4ED8; }',
    '.agy-prism-switch-btn {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  gap: 3px;',
    '  max-width: 100%;',
    '  padding: 3px 10px;',
    '  border-radius: 999px;',
    '  border: 1px solid transparent;',
    '  background: transparent;',
    '  color: var(--agy-prism-muted);',
    '  font-size: 12.5px;',
    '  font-weight: 500;',
    '  cursor: pointer;',
    '  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;',
    '}',
    '.agy-prism-switch-btn:hover, .agy-prism-switch-btn:active {',
    '  background: var(--agy-prism-card-hover);',
    '  border-color: var(--agy-prism-card-border);',
    '  color: var(--agy-prism-fg);',
    '}',

    /* Dual Orchestrator Panel */
    '.agy-prism-orch-wrap {',
    '  display: flex;',
    '  flex-direction: column;',
    '  gap: 8px;',
    '  padding: 2px 4px 6px;',
    '  overflow-y: auto;',
    '  min-height: 0;',
    '  flex: 1 1 auto;',
    '}',
    '.agy-prism-role-card {',
    '  display: flex;',
    '  flex-direction: column;',
    '  gap: 8px;',
    '  padding: 9px 10px;',
    '  border-radius: 12px;',
    '  background: var(--agy-prism-card-bg);',
    '  border: 1px solid var(--agy-prism-card-border);',
    '}',
    '.agy-prism-role-head {',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: space-between;',
    '  gap: 8px;',
    '  min-height: 28px;',
    '}',
    '.agy-prism-role-tag {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  height: 20px;',
    '  padding: 0 7px;',
    '  border-radius: 6px;',
    '  font-size: 11px;',
    '  font-weight: 700;',
    '  flex-shrink: 0;',
    '}',
    '.agy-prism-role-tag.is-arch { background: var(--agy-prism-role-arch-bg); color: var(--agy-prism-role-arch-fg); border: 1px solid var(--agy-prism-role-arch-bd); }',
    '.agy-prism-role-tag.is-eng { background: var(--agy-prism-role-eng-bg); color: var(--agy-prism-role-eng-fg); border: 1px solid var(--agy-prism-role-eng-bd); }',
    '.agy-prism-role-picker-btn {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  gap: 6px;',
    '  min-width: 0;',
    '  flex: 1 1 auto;',
    '  min-height: 28px;',
    '  padding: 3px 8px;',
    '  border-radius: 8px;',
    '  border: 1px solid var(--agy-prism-card-border);',
    '  background: transparent;',
    '  color: var(--agy-prism-fg);',
    '  font-size: 12.5px;',
    '  font-weight: 600;',
    '  cursor: pointer;',
    '  text-align: left;',
    '}',
    '.agy-prism-role-picker-btn:hover, .agy-prism-role-picker-btn:active { background: var(--agy-prism-card-hover); }',
    '.agy-prism-tier-pill {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  height: 20px;',
    '  padding: 0 8px;',
    '  border-radius: 999px;',
    '  font-size: 11px;',
    '  font-weight: 700;',
    '  flex-shrink: 0;',
    '  background: var(--agy-prism-pill-bg);',
    '  color: var(--agy-prism-pill-fg);',
    '  border: 1px solid var(--agy-prism-pill-bd);',
    '}',

    /* Dynamic Right-to-Left Starry Resistance Slider */
    '.agy-prism-slider {',
    '  position: relative;',
    '  width: 100%;',
    '  height: var(--agy-track-h, 36px);',
    '  border-radius: 999px;',
    '  background: var(--agy-prism-track-bg);',
    '  border: 1px solid var(--agy-prism-track-border);',
    '  box-shadow: var(--agy-prism-track-shadow);',
    '  cursor: pointer;',
    '  touch-action: none;',
    '  outline: none;',
    '  box-sizing: border-box;',
    '}',
    '.agy-prism-slider.is-compact { --agy-track-h: 30px; --agy-knob-d: 24px; --agy-knob-r: 15px; }',
    '.agy-prism-slider:not(.is-compact) { --agy-track-h: 36px; --agy-knob-d: 28px; --agy-knob-r: 18px; }',
    '.agy-prism-slider:focus-visible { box-shadow: var(--agy-prism-track-shadow), 0 0 0 2px rgba(96, 165, 250, 0.55); }',
    '.agy-prism-slider-fill {',
    '  position: absolute;',
    '  top: 0;',
    '  bottom: 0;',
    '  left: 0;',
    '  width: clamp(var(--agy-track-h), calc(var(--agy-knob-r) * 2 + (100% - var(--agy-knob-r) * 2) * var(--agy-pct, 0)), 100%);',
    '  border-radius: 999px;',
    '  background: var(--agy-prism-fill-bg);',
    '  box-shadow: var(--agy-prism-fill-glow);',
    '  overflow: hidden;',
    '  pointer-events: none;',
    '  transition: width 220ms cubic-bezier(0.22, 1.15, 0.36, 1);',
    '}',
    '.agy-prism-slider[data-dragging="true"] .agy-prism-slider-fill { transition: none; }',
    '@keyframes agy-prism-star-rtl {',
    '  0% { transform: translate3d(0, 0, 0); }',
    '  100% { transform: translate3d(-50%, 0, 0); }',
    '}',
    '.agy-prism-star-marquee {',
    '  position: absolute;',
    '  top: 0;',
    '  left: 0;',
    '  width: calc(var(--agy-track-w, 268px) * 2);',
    '  height: 100%;',
    '  display: flex;',
    '  pointer-events: none;',
    '  will-change: transform;',
    '  animation: agy-prism-star-rtl 4.8s linear infinite;',
    '}',
    '.agy-prism-star-marquee.is-slow {',
    '  animation-duration: 8.6s;',
    '  opacity: 0.78;',
    '}',
    '.agy-prism-star-tile {',
    '  position: relative;',
    '  width: 50%;',
    '  height: 100%;',
    '  flex-shrink: 0;',
    '}',
    '.agy-prism-star {',
    '  position: absolute;',
    '  border-radius: 999px;',
    '  background: #FFFFFF;',
    '  box-shadow: 0 0 5px rgba(255, 255, 255, 0.92), 0 0 10px rgba(191, 219, 254, 0.55);',
    '  transform: translate(-50%, -50%);',
    '}',
    '.agy-prism-slider-ticks-overlay {',
    '  position: absolute;',
    '  inset: 0;',
    '  pointer-events: none;',
    '}',
    '.agy-prism-tick-dot {',
    '  position: absolute;',
    '  top: 50%;',
    '  width: 4px;',
    '  height: 4px;',
    '  border-radius: 999px;',
    '  background: var(--agy-prism-dot);',
    '  transform: translate(-50%, -50%);',
    '}',
    '.agy-prism-tick-dot.is-reached { background: var(--agy-prism-dot-on); }',
    '.agy-prism-slider-knob {',
    '  position: absolute;',
    '  top: 50%;',
    '  left: calc(var(--agy-knob-r) + (100% - var(--agy-knob-r) * 2) * var(--agy-pct, 0));',
    '  width: var(--agy-knob-d);',
    '  height: var(--agy-knob-d);',
    '  border-radius: 999px;',
    '  background: var(--agy-prism-knob-bg);',
    '  box-shadow: var(--agy-prism-knob-shadow);',
    '  transform: translate(-50%, -50%);',
    '  pointer-events: none;',
    '  transition: left 220ms cubic-bezier(0.22, 1.15, 0.36, 1), transform 140ms ease;',
    '}',
    '.agy-prism-slider[data-dragging="true"] .agy-prism-slider-knob {',
    '  transition: none;',
    '  transform: translate(-50%, -50%) scale(1.08);',
    '}',
    '.agy-prism-ticks-row {',
    '  display: grid;',
    '  grid-auto-flow: column;',
    '  grid-auto-columns: minmax(0, 1fr);',
    '  gap: 4px;',
    '  width: 100%;',
    '}',
    '.agy-prism-tick-btn {',
    '  appearance: none;',
    '  border: none;',
    '  background: transparent;',
    '  padding: 4px 2px;',
    '  border-radius: 7px;',
    '  font-size: 11px;',
    '  font-weight: 500;',
    '  line-height: 1.15;',
    '  color: var(--agy-prism-muted);',
    '  text-align: center;',
    '  cursor: pointer;',
    '}',
    '.agy-prism-tick-btn.is-active {',
    '  color: #93C5FD;',
    '  background: rgba(59, 130, 246, 0.14);',
    '  font-weight: 700;',
    '}',
    'html.light .agy-prism-tick-btn.is-active, body.light .agy-prism-tick-btn.is-active, [data-theme="light"] .agy-prism-tick-btn.is-active {',
    '  color: #1D4ED8;',
    '  background: rgba(37, 99, 235, 0.10);',
    '}',

    /* Sub-picker list rows */
    '.agy-prism-sublist {',
    '  display: flex;',
    '  flex-direction: column;',
    '  gap: 2px;',
    '  overflow-y: auto;',
    '  min-height: 0;',
    '  flex: 1 1 auto;',
    '  padding: 2px 4px 6px;',
    '}',
    '.agy-prism-subrow {',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: space-between;',
    '  gap: 8px;',
    '  width: 100%;',
    '  min-height: 40px;',
    '  padding: 6px 10px;',
    '  border-radius: 9px;',
    '  border: none;',
    '  background: transparent;',
    '  color: var(--agy-prism-fg);',
    '  font-size: 13px;',
    '  text-align: left;',
    '  cursor: pointer;',
    '}',
    '.agy-prism-subrow:hover, .agy-prism-subrow:active { background: var(--agy-prism-card-hover); }',
    '.agy-prism-subrow[data-active="true"] { background: rgba(59, 130, 246, 0.12); font-weight: 600; }',
    /* Compact effort proportions at every viewport size. */
    ".agy-prism-codex-card { min-width: 268px; gap: 10px; padding: 4px 8px 10px; }",
    ".agy-prism-codex-head { min-height: 34px; gap: 8px; }",
    ".agy-prism-codex-effort { font-size: 15px; line-height: 1.15; }",
    ".agy-prism-switch-btn { font-size: 12px; padding: 1px 8px; }",
    ".agy-prism-slider:not(.is-compact) { --agy-track-h: 24px; --agy-knob-d: 28px; --agy-knob-r: 14px; }",
    ".agy-prism-slider.is-compact { --agy-track-h: 20px; --agy-knob-d: 24px; --agy-knob-r: 12px; }",
    ".agy-prism-codex-card .agy-prism-slider::before { content: \"\"; position: absolute; inset: -10px 0; }",
    ".agy-prism-codex-card .agy-prism-ticks-row { display: none; }",
    ".agy-prism-codex-card .agy-prism-slider-fill { box-shadow: none; }",
    '/* Sleek flat proportions in short landscape viewports (matches Codex bar) */',
    '@media (max-height: 520px), (orientation: landscape) and (max-height: 540px) {',
    '  .agy-prism-codex-card { min-width: 268px; gap: 6px; padding: 3px 6px 5px; }',
    '  .agy-prism-codex-head { min-height: 30px; gap: 8px; }',
    '  .agy-prism-codex-effort { font-size: 15px; line-height: 1.15; }',
    '  .agy-prism-switch-btn { font-size: 11.5px; padding: 1px 8px; }',
    '  .agy-prism-slider:not(.is-compact) { --agy-track-h: 24px; --agy-knob-d: 22px; --agy-knob-r: 12px; }',
    '  .agy-prism-slider.is-compact { --agy-track-h: 20px; --agy-knob-d: 18px; --agy-knob-r: 10px; }',
    '  .agy-prism-tick-dot { width: 3px; height: 3px; }',
    '  .agy-prism-ticks-row { gap: 2px; }',
    '  .agy-prism-tick-btn { font-size: 10px; padding: 2px 2px; border-radius: 5px; }',
    '  .agy-prism-topbar { padding: 1px 6px 4px; gap: 6px; }',
    '  .agy-prism-orch-wrap { gap: 5px; padding: 1px 4px 4px; }',
    '  .agy-prism-role-card { gap: 4px; padding: 6px 8px; border-radius: 10px; }',
    '  .agy-prism-role-head { min-height: 24px; gap: 6px; }',
    '  .agy-prism-role-picker-btn { min-height: 24px; padding: 2px 6px; font-size: 12px; }',
    '  .agy-prism-role-tag, .agy-prism-tier-pill { height: 18px; font-size: 10.5px; }',
    '}',
    '@media (prefers-reduced-motion: reduce) {',
    '  .agy-prism-star-marquee { animation: none !important; }',
    '  .agy-prism-slider-fill, .agy-prism-slider-knob { transition: none !important; }',
    '}',

    /* Circular context % ring + Composer footer icon & portrait compact sizing */
    '.agy-ctx-ring-btn {',
    '  width: 28px;',
    '  height: 28px;',
    '  padding: 0;',
    '  border: none;',
    '  background: transparent;',
    '}',
    '.agy-ctx-ring-pct {',
    '  position: absolute;',
    '  inset: 0;',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  font-size: 8.5px;',
    '  font-weight: 700;',
    '  line-height: 1;',
    '  letter-spacing: -0.03em;',
    '}',
    '.agy-ctx-ring-pct[data-wide="1"] { font-size: 7.2px; }',
    '.agy-composer-footer [data-testid="model-selector-trigger"] .agy-prism-provider-icon { width: 15px; height: 15px; }',
    '.agy-composer-footer [data-testid="model-selector-trigger"] .agy-prism-provider-icon svg { width: 15px; height: 15px; }',
    '@media (max-width: 520px) {',
    '  .agy-composer-footer { gap: 2px !important; padding: 1px 0 !important; }',
    '  .agy-composer-footer > div { gap: 2px !important; }',
    '  .agy-composer-footer > div > div { gap: 2px !important; }',
    '  .agy-composer-footer [data-testid="model-selector-trigger"] { height: 26px !important; padding: 0 5px !important; gap: 3px !important; font-size: 11px !important; line-height: 1.15 !important; }',
    '  .agy-composer-footer [data-testid="model-selector-trigger"] .agy-prism-provider-icon { width: 13px !important; height: 13px !important; }',
    '  .agy-composer-footer [data-testid="model-selector-trigger"] .agy-prism-provider-icon svg { width: 13px !important; height: 13px !important; }',
    '  .agy-composer-footer [data-testid="model-selector-trigger"] .google-symbols { font-size: 13px !important; }',
    '  .agy-composer-footer button:not([data-testid="agy-context-indicator"]):not([data-testid="model-selector-trigger"]) { height: 26px !important; min-height: 26px !important; font-size: 11px !important; padding-left: 5px !important; padding-right: 5px !important; gap: 2px !important; }',
    '  .agy-composer-footer button:not([data-testid="agy-context-indicator"]):not([data-testid="model-selector-trigger"]) .google-symbols { font-size: 14px !important; }',
    '  .agy-ctx-ring-btn { width: 25px !important; height: 25px !important; }',
    '  .agy-ctx-ring-pct { font-size: 7.6px !important; }',
    '  .agy-ctx-ring-pct[data-wide="1"] { font-size: 6.5px !important; }',
    '}'
  ].join('\n');

  function ensureStyles() {
    try {
      var doc = typeof document !== 'undefined' ? document : null;
      if (!doc) return;
      if (cachedStyleEl && cachedStyleEl.isConnected) return;
      var existing = doc.getElementById(STYLE_ID);
      if (existing) {
        cachedStyleEl = existing;
        return;
      }
      var target = doc.head || doc.documentElement;
      if (!target) return;
      var el = doc.createElement('style');
      el.id = STYLE_ID;
      el.textContent = PRISM_CSS;
      target.appendChild(el);
      cachedStyleEl = el;
    } catch (_) {}
  }

  function blurActiveEditor() {
    try {
      var ae = typeof document !== 'undefined' ? document.activeElement : null;
      if (ae && (ae.isContentEditable || ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT')) {
        ae.blur();
      }
    } catch (_) {}
  }

  function clamp01(v) {
    if (!Number.isFinite(v)) return 0;
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function detectProvider(label, baseName, isOrchestrator) {
    var mc = typeof window !== 'undefined' ? window.__agyModelCatalog : null;
    if (mc && typeof mc.detectProvider === 'function') {
      var p = mc.detectProvider(label, baseName, isOrchestrator);
      return p === 'unknown' ? 'gemini' : p;
    }
    if (isOrchestrator) return 'orchestrator';
    var txt = String(baseName || label || '').trim();
    if (!txt) return 'gemini';
    if (/\borchestrator\b/i.test(txt)) return 'orchestrator';
    if (/\b(claude|opus|sonnet|haiku|anthropic)\b/i.test(txt)) return 'claude';
    if (/\b(gpt|openai|oss|codex|o[134](?:-|\b))\b/i.test(txt)) return 'openai';
    if (/\b(gemini|neon|carbon|argon|hydrogen|flash|pro|ultra)\b/i.test(txt)) return 'gemini';
    return 'gemini';
  }

  function renderProviderSvg(E, provider, size) {
    var s = size || 16;
    var nativeIcons = window.__agyDesktopVisuals;
    if (nativeIcons) {
      var names = {gemini:'Gemini',claude:'Claude',openai:'GPT',orchestrator:'Orchestrator'};
      var nativeIcon = nativeIcons.renderIcon(E, names[provider] || provider, null, s);
      if (nativeIcon) return nativeIcon;
    }
    if (provider === 'orchestrator') return null; // No substitute for the shared native header component.
    if (provider === 'claude') {
      // Anthropic / Claude geometric sunburst
      return E.createElement(
        'svg',
        { viewBox: '0 0 24 24', width: s, height: s, fill: 'none', 'aria-hidden': 'true' },
        E.createElement('g', { stroke: '#D97757', strokeWidth: '2.1', strokeLinecap: 'round' },
          E.createElement('line', { x1: '12', y1: '2.5', x2: '12', y2: '9' }),
          E.createElement('line', { x1: '12', y1: '15', x2: '12', y2: '21.5' }),
          E.createElement('line', { x1: '3.2', y1: '8.5', x2: '9.2', y2: '10.8' }),
          E.createElement('line', { x1: '14.8', y1: '13.2', x2: '20.8', y2: '15.5' }),
          E.createElement('line', { x1: '20.8', y1: '8.5', x2: '14.8', y2: '10.8' }),
          E.createElement('line', { x1: '9.2', y1: '13.2', x2: '3.2', y2: '15.5' }),
          E.createElement('line', { x1: '6.4', y1: '4.2', x2: '10.2', y2: '9.5' }),
          E.createElement('line', { x1: '13.8', y1: '14.5', x2: '17.6', y2: '19.8' }),
          E.createElement('line', { x1: '17.6', y1: '4.2', x2: '13.8', y2: '9.5' }),
          E.createElement('line', { x1: '10.2', y1: '14.5', x2: '6.4', y2: '19.8' })
        )
      );
    }
    if (provider === 'openai') {
      // OpenAI 6-petal geometric knot
      return E.createElement(
        'svg',
        { viewBox: '0 0 24 24', width: s, height: s, fill: 'none', 'aria-hidden': 'true' },
        E.createElement('g', { stroke: '#10A37F', strokeWidth: '1.7', strokeLinejoin: 'round', strokeLinecap: 'round' },
          E.createElement('circle', { cx: '12', cy: '7.6', r: '3.9' }),
          E.createElement('circle', { cx: '15.8', cy: '9.8', r: '3.9' }),
          E.createElement('circle', { cx: '15.8', cy: '14.2', r: '3.9' }),
          E.createElement('circle', { cx: '12', cy: '16.4', r: '3.9' }),
          E.createElement('circle', { cx: '8.2', cy: '14.2', r: '3.9' }),
          E.createElement('circle', { cx: '8.2', cy: '9.8', r: '3.9' })
        )
      );
    }
    // Four-colour sparkle, shared across every effort level.
    return E.createElement('span', { 'aria-hidden': 'true', 'data-agy-rainbow-logo': 'gemini', style: { display: 'inline-block', width: s, height: s, background: 'conic-gradient(from 0deg,#4285f4,#34a853,#fbbc04,#ea4335,#a142f4,#4285f4)', clipPath: 'polygon(50% 0,64% 36%,100% 50%,64% 64%,50% 100%,36% 64%,0 50%,36% 36%)' } });
  }

  function renderModelBadge(opts) {
    if (!opts || !opts.E) return null;
    ensureStyles();
    var E = opts.E;
    var provider = detectProvider(opts.label, opts.baseName, opts.isOrchestrator);
    return E.createElement(
      'span',
      {
        'data-testid': 'agy-prism-model-badge',
        'data-provider': provider,
        'data-selected': opts.isSelected ? 'true' : 'false',
        'data-disabled': opts.disabled ? 'true' : 'false',
        'data-ag-no-i18n': '1',
        'aria-hidden': 'true',
        className: 'agy-prism-provider-icon notranslate'
      },
      window.__agyDesktopVisuals?.renderIcon(E, opts.isOrchestrator ? 'Orchestrator' : (opts.baseName || opts.label), opts.iconDetails, 16) || renderProviderSvg(E, provider, 16)
    );
  }

  function translateEffortDisplay(rawLabel, effortKey) {
    var mc = typeof window !== 'undefined' ? window.__agyModelCatalog : null;
    var norm = mc && typeof mc.normalizeEffort === 'function' ? mc.normalizeEffort(effortKey || rawLabel) : '';
    var k = norm || String(effortKey || '').trim().toLowerCase();
    var low = String(rawLabel || '').trim().toLowerCase();
    var enVal = EFFORT_EN_MAP[k] || EFFORT_EN_MAP[low];
    var zhVal = EFFORT_ZH_MAP[k] || EFFORT_ZH_MAP[low];
    if (enVal || zhVal) {
      return t(enVal || String(rawLabel || effortKey || '').trim(), zhVal || enVal);
    }
    return String(rawLabel || effortKey || '').trim();
  }

  function getEffortOption(byEffort, eff) {
    if (!byEffort) return null;
    if (typeof byEffort.get === 'function') return byEffort.get(eff) || null;
    return byEffort[eff] || null;
  }

  function resolveEffortLabel(formatFn, eff, opt) {
    var raw = '';
    if (typeof formatFn === 'function') {
      try {
        raw = formatFn(eff, opt);
      } catch (_) {}
    }
    return translateEffortDisplay(raw, eff);
  }

  function nearestNotchIndex(rawPct, count) {
    if (count <= 1) return 0;
    var p = clamp01(Number(rawPct));
    return Math.max(0, Math.min(count - 1, Math.round(p * (count - 1))));
  }

  // Asymmetric hysteresis around notch midpoints (0.5 +/- deadband) prevents label flicker during drag.
  function hysteresisTargetIndex(currentIdx, rawPct, count, deadband) {
    if (count <= 1) return 0;
    var step = 1 / (count - 1);
    var p = clamp01(Number(rawPct));
    var band = (typeof deadband === 'number' && deadband >= 0 && deadband < 0.45) ? deadband : 0.08;
    var idx = Math.max(0, Math.min(count - 1, Math.round(Number(currentIdx) || 0)));
    var curPct = idx * step;
    if (p > curPct) {
      while (idx < count - 1 && p >= (idx + 0.5 + band) * step - 1e-9) {
        idx += 1;
      }
    } else if (p < curPct) {
      while (idx > 0 && p <= (idx - 0.5 - band) * step + 1e-9) {
        idx -= 1;
      }
    }
    return idx;
  }

  function isKnobHit(clientX, rect, currentPct, count) {
    if (!rect || !Number.isFinite(rect.width) || rect.width <= 0) return false;
    var pad = Math.max(10, (rect.height || 24) / 2);
    var usable = Math.max(1, rect.width - pad * 2);
    var knobX = rect.left + pad + usable * clamp01(Number(currentPct));
    var stepPx = count > 1 ? usable / (count - 1) : usable;
    var hitRadius = Math.min(Math.max(22, (rect.height || 24) * 0.9), stepPx * 0.42);
    return Math.abs(clientX - knobX) <= hitRadius;
  }

  function renderStarTile(E, specs, prefix) {
    return E.createElement(
      'div',
      { className: 'agy-prism-star-tile' },
      specs.map(function (st, idx) {
        return E.createElement('span', {
          key: prefix + '-' + idx,
          className: 'agy-prism-star',
          style: {
            left: st.x + '%',
            top: st.y + '%',
            width: st.s + 'px',
            height: st.s + 'px',
            opacity: st.o
          }
        });
      })
    );
  }

  function StarryResistanceSlider(props) {
    var E = props.E;
    var effortGroup = props.effortGroup;
    var efforts = (effortGroup && Array.isArray(effortGroup.efforts)) ? effortGroup.efforts : [];
    var count = efforts.length;
    var rawIdx = efforts.indexOf(props.currentEffort);
    var currentIdx = rawIdx >= 0 ? rawIdx : 0;

    var dragState = (0, E.useState)(null);
    var dragPct = dragState[0];
    var setDragPct = dragState[1];
    var pendingState = (0, E.useState)(null);
    var pendingIdx = pendingState[0];
    var setPendingIdx = pendingState[1];
    var draggingRef = (0, E.useRef)(false);
    var pointerIdRef = (0, E.useRef)(null);
    var lastPctRef = (0, E.useRef)(0);
    var previewIdxRef = (0, E.useRef)(currentIdx);
    var interactionRef = (0, E.useRef)(null);
    var sliderRef = (0, E.useRef)(null);
    var winCleanupRef = (0, E.useRef)(null);
    var endHandlerRef = (0, E.useRef)(null);

    (0, E.useEffect)(function () {
      setPendingIdx(null);
    }, [props.currentEffort, effortGroup]);

    (0, E.useEffect)(function () {
      var el = sliderRef.current;
      if (!el || typeof window === 'undefined') return;
      function syncWidth() {
        var w = el.clientWidth || (el.getBoundingClientRect ? el.getBoundingClientRect().width : 0);
        if (w > 0) {
          el.style.setProperty('--agy-track-w', Math.round(w) + 'px');
        }
      }
      syncWidth();
      var ro = null;
      if (typeof window.ResizeObserver === 'function') {
        ro = new window.ResizeObserver(syncWidth);
        ro.observe(el);
      } else {
        window.addEventListener('resize', syncWidth);
      }
      return function () {
        if (ro) ro.disconnect();
        else window.removeEventListener('resize', syncWidth);
      };
    }, [count, props.compact]);

    (0, E.useEffect)(function () {
      return function () {
        if (typeof winCleanupRef.current === 'function') {
          winCleanupRef.current();
          winCleanupRef.current = null;
        }
      };
    }, []);

    var effectiveIdx = pendingIdx !== null ? Math.max(0, Math.min(count - 1, pendingIdx)) : currentIdx;
    if (!draggingRef.current) {
      previewIdxRef.current = effectiveIdx;
    }

    if (count <= 1) return null;

    var settledPct = count > 1 ? effectiveIdx / (count - 1) : 0;
    var displayPct = dragPct !== null ? dragPct : settledPct;

    function pctFromEvent(ev) {
      var el = sliderRef.current || ev.currentTarget;
      var rect = el.getBoundingClientRect();
      var pad = Math.max(10, rect.height / 2);
      var usable = Math.max(1, rect.width - pad * 2);
      return clamp01((ev.clientX - rect.left - pad) / usable);
    }

    function commitIdx(idx) {
      var clamped = Math.max(0, Math.min(count - 1, idx));
      var targetEff = efforts[clamped];
      var opt = getEffortOption(effortGroup.byEffort, targetEff);
      if (opt && typeof props.onPickOption === 'function') {
        props.onPickOption(opt);
      }
    }

    function detachWinEnd() {
      if (typeof winCleanupRef.current === 'function') {
        winCleanupRef.current();
        winCleanupRef.current = null;
      }
    }

    function onPointerEnd(ev) {
      var inter = interactionRef.current;
      if (!inter) return;
      if (ev && ev.pointerId !== undefined && inter.pointerId !== null && ev.pointerId !== inter.pointerId) return;
      if (ev && ev.stopPropagation) ev.stopPropagation();
      var pid = inter.pointerId;
      var wasPromoted = inter.promoted;
      interactionRef.current = null;
      draggingRef.current = false;
      pointerIdRef.current = null;
      detachWinEnd();
      try {
        var el = sliderRef.current || (ev && ev.currentTarget);
        if (el && typeof el.releasePointerCapture === 'function' && pid !== null) {
          el.releasePointerCapture(pid);
        }
      } catch (_) {}
      if (wasPromoted) {
        var finalIdx = nearestNotchIndex(lastPctRef.current, count);
        previewIdxRef.current = finalIdx;
        setPendingIdx(finalIdx);
        setDragPct(null);
        if (typeof props.onPreviewEffort === 'function') {
          props.onPreviewEffort(null);
        }
        commitIdx(finalIdx);
      } else {
        setDragPct(null);
        if (typeof props.onPreviewEffort === 'function') {
          props.onPreviewEffort(null);
        }
      }
    }
    endHandlerRef.current = onPointerEnd;

    function attachWinEnd() {
      detachWinEnd();
      if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
      var onWin = function (ev) {
        if (typeof endHandlerRef.current === 'function') {
          endHandlerRef.current(ev);
        }
      };
      window.addEventListener('pointerup', onWin, true);
      window.addEventListener('pointercancel', onWin, true);
      winCleanupRef.current = function () {
        window.removeEventListener('pointerup', onWin, true);
        window.removeEventListener('pointercancel', onWin, true);
      };
    }

    function onPointerDown(ev) {
      if (ev.button !== undefined && ev.button !== 0) return;
      if (ev.preventDefault) ev.preventDefault();
      ev.stopPropagation();
      blurActiveEditor();
      var el = sliderRef.current || ev.currentTarget;
      var rect = el.getBoundingClientRect();
      if (rect && rect.width > 0) {
        el.style.setProperty('--agy-track-w', Math.round(rect.width) + 'px');
      }
      var pid = ev.pointerId !== undefined ? ev.pointerId : null;
      pointerIdRef.current = pid;
      try {
        if (el && typeof el.setPointerCapture === 'function' && pid !== null) {
          el.setPointerCapture(pid);
        }
      } catch (_) {}
      attachWinEnd();

      var p = pctFromEvent(ev);
      var hitKnob = isKnobHit(ev.clientX, rect, settledPct, count);
      if (hitKnob) {
        interactionRef.current = { mode: 'knob', pointerId: pid, startX: ev.clientX, promoted: true };
        draggingRef.current = true;
        lastPctRef.current = settledPct;
        setPendingIdx(null);
        setDragPct(settledPct);
        previewIdxRef.current = effectiveIdx;
        if (typeof props.onPreviewEffort === 'function') {
          props.onPreviewEffort(efforts[effectiveIdx]);
        }
      } else {
        var tapIdx = nearestNotchIndex(p, count);
        var tapPct = count > 1 ? tapIdx / (count - 1) : 0;
        interactionRef.current = { mode: 'track', pointerId: pid, startX: ev.clientX, promoted: false };
        draggingRef.current = false;
        lastPctRef.current = tapPct;
        previewIdxRef.current = tapIdx;
        setDragPct(null);
        setPendingIdx(tapIdx);
        if (typeof props.onPreviewEffort === 'function') {
          props.onPreviewEffort(null);
        }
        commitIdx(tapIdx);
      }
    }

    function onPointerMove(ev) {
      var inter = interactionRef.current;
      if (!inter) return;
      if (inter.pointerId !== null && ev.pointerId !== undefined && ev.pointerId !== inter.pointerId) return;
      if (ev.preventDefault) ev.preventDefault();
      ev.stopPropagation();
      if (inter.mode === 'track' && !inter.promoted) {
        if (Math.abs(ev.clientX - inter.startX) < 8) return;
        inter.promoted = true;
        draggingRef.current = true;
        setPendingIdx(null);
      }
      var p = pctFromEvent(ev);
      lastPctRef.current = p;
      setDragPct(p);
      var nextPrev = hysteresisTargetIndex(previewIdxRef.current, p, count);
      if (nextPrev !== previewIdxRef.current) {
        previewIdxRef.current = nextPrev;
        if (typeof props.onPreviewEffort === 'function') {
          props.onPreviewEffort(efforts[nextPrev]);
        }
      }
    }

    function onKeyDown(ev) {
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') {
        ev.preventDefault();
        ev.stopPropagation();
        var prevIdx = Math.max(0, effectiveIdx - 1);
        setPendingIdx(prevIdx);
        commitIdx(prevIdx);
      } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        ev.stopPropagation();
        var nextIdx = Math.min(count - 1, effectiveIdx + 1);
        setPendingIdx(nextIdx);
        commitIdx(nextIdx);
      }
    }

    var dotNodes = efforts.map(function (eff, idx) {
      var np = count > 1 ? idx / (count - 1) : 0;
      return E.createElement('span', {
        key: 'dot-' + eff,
        'aria-hidden': 'true',
        className: 'agy-prism-tick-dot' + (np <= displayPct + 1e-6 ? ' is-reached' : ''),
        style: { left: 'calc(var(--agy-knob-r) + (100% - var(--agy-knob-r) * 2) * ' + np + ')' }
      });
    });

    var tickButtons = efforts.map(function (eff, idx) {
      var opt = getEffortOption(effortGroup.byEffort, eff);
      var lbl = resolveEffortLabel(props.formatEffortLabel, eff, opt);
      var isAct = idx === effectiveIdx;
      return E.createElement(
        'button',
        {
          key: 'tk-' + eff,
          type: 'button',
          'data-testid': props.tickTestId || 'agy-prism-effort-tick',
          'data-effort': eff,
          'data-active': isAct ? 'true' : 'false',
          'data-ag-no-i18n': '1',
          className: 'agy-prism-tick-btn notranslate' + (isAct ? ' is-active' : ''),
          onClick: function (ev) {
            ev.stopPropagation();
            blurActiveEditor();
            setPendingIdx(idx);
            if (typeof props.onPreviewEffort === 'function') {
              props.onPreviewEffort(null);
            }
            commitIdx(idx);
          }
        },
        lbl
      );
    });

    var curOpt = getEffortOption(effortGroup.byEffort, efforts[effectiveIdx]);
    var activeLabel = resolveEffortLabel(props.formatEffortLabel, efforts[effectiveIdx], curOpt);

    return E.createElement(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: props.compact ? '5px' : '7px' } },
      E.createElement(
        'div',
        {
          ref: sliderRef,
          'data-testid': props.sliderTestId || 'agy-prism-effort-slider',
          role: 'slider',
          tabIndex: 0,
          'aria-label': props.ariaLabel || t('Reasoning effort', '推理等級'),
          'aria-valuemin': 0,
          'aria-valuemax': count - 1,
          'aria-valuenow': effectiveIdx,
          'aria-valuetext': activeLabel,
          'data-dragging': dragPct !== null ? 'true' : 'false',
          className: 'agy-prism-slider' + (props.compact ? ' is-compact' : ''),
          style: { '--agy-pct': String(displayPct) },
          onPointerDown: onPointerDown,
          onPointerMove: onPointerMove,
          onPointerUp: onPointerEnd,
          onPointerCancel: onPointerEnd,
          onLostPointerCapture: onPointerEnd,
          onKeyDown: onKeyDown,
          onClick: function (ev) { ev.stopPropagation(); }
        },
        E.createElement(
          'div',
          { className: 'agy-prism-slider-fill', 'aria-hidden': 'true' },
          E.createElement(
            'div',
            { className: 'agy-prism-star-marquee' },
            renderStarTile(E, STAR_TILE_FAST, 'f1'),
            renderStarTile(E, STAR_TILE_FAST, 'f2')
          ),
          E.createElement(
            'div',
            { className: 'agy-prism-star-marquee is-slow' },
            renderStarTile(E, STAR_TILE_SLOW, 's1'),
            renderStarTile(E, STAR_TILE_SLOW, 's2')
          )
        ),
        E.createElement('div', { className: 'agy-prism-slider-ticks-overlay', 'aria-hidden': 'true' }, dotNodes),
        E.createElement('div', { className: 'agy-prism-slider-knob', 'aria-hidden': 'true' })
      ),
      E.createElement('div', { className: 'agy-prism-ticks-row' }, tickButtons)
    );
  }

  function stripEffortSuffix(label, effortGroup) {
    if (effortGroup && effortGroup.base) return String(effortGroup.base);
    var mc = typeof window !== 'undefined' ? window.__agyModelCatalog : null;
    if (mc && typeof mc.stripEffortSuffix === 'function') {
      return mc.stripEffortSuffix(label, effortGroup);
    }
    return String(label || '').replace(/\s*\((?:low|medium|high|xhigh|extra|max|minimal|off|低|中|高|極高)\)\s*$/i, '').replace(/\s+(?:Low|Medium|High|Extra High|XHigh|Max|低|中|高|極高)$/i, '').trim();
  }

  function pickOptionMatchingEffort(group, preferredEffort) {
    if (!group || !Array.isArray(group.efforts) || !group.efforts.length) return null;
    if (preferredEffort && group.efforts.indexOf(preferredEffort) !== -1) {
      return getEffortOption(group.byEffort, preferredEffort);
    }
    var fallback = group.efforts.indexOf('high') !== -1
      ? 'high'
      : group.efforts[group.efforts.length - 1];
    return getEffortOption(group.byEffort, fallback);
  }

  function RoleSubPicker(props) {
    var E = props.E;
    var rx = props.rx;
    var rawRows = Array.isArray(props.rows) ? props.rows : [];
    var mc = typeof window !== 'undefined' ? window.__agyModelCatalog : null;
    var seenFam = Object.create(null);
    var rows = rawRows.filter(function (row) {
      if (!row) return false;
      var isFam = row.kind === 'family' && row.group;
      var lbl = isFam ? (row.group.base || row.groupKey || '') : (row.option ? row.option.label : '');
      var key = isFam
        ? (mc && typeof mc.slugifyFamily === 'function' ? mc.slugifyFamily(lbl) : String(lbl).toLowerCase())
        : ('opt:' + (row.option && row.option.value !== undefined ? String(row.option.value) : lbl));
      if (!key) return true;
      if (seenFam[key]) return false;
      seenFam[key] = true;
      return true;
    });
    var currentOption = props.activeOption;
    var currentEffort = props.currentEffort;
    var currentBase = currentOption
      ? stripEffortSuffix(currentOption.label, props.activeEffortGroup)
      : '';

    return E.createElement(
      E.Fragment,
      null,
      E.createElement(
        'div',
        { className: 'agy-prism-topbar' },
        E.createElement(
          'button',
          {
            type: 'button',
            'data-testid': 'agy-prism-subpicker-back',
            className: 'agy-prism-back-btn',
            onClick: function (ev) {
              ev.stopPropagation();
              props.onBack();
            }
          },
          rx && E.createElement(rx, { name: 'chevron_left', size: 16 }),
          E.createElement('span', null, props.title)
        )
      ),
      E.createElement(
        'div',
        { className: 'agy-prism-sublist', onClick: function (ev) { ev.stopPropagation(); } },
        props.allowDefault && E.createElement(
          'button',
          {
            type: 'button',
            'data-testid': 'agy-prism-subrow',
            'data-active': props.isServerDefault ? 'true' : 'false',
            className: 'agy-prism-subrow',
            onClick: function (ev) {
              ev.stopPropagation();
              blurActiveEditor();
              props.onPickOption(null);
              props.onBack();
            }
          },
          E.createElement(
            'span',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0 } },
            renderModelBadge({ E: E, label: 'Orchestrator', baseName: 'Orchestrator', isOrchestrator: true }),
            E.createElement('span', { className: 'truncate' }, t('Default (Auto)', '預設（自動）'))
          ),
          props.isServerDefault && rx && E.createElement(rx, { name: 'check', size: 15 })
        ),
        rows.map(function (row, idx) {
          var isFam = row.kind === 'family' && row.group;
          var baseLabel = isFam ? (row.group.base || row.groupKey) : (row.option ? row.option.label : '');
          var isAct = !props.isServerDefault && (
            isFam
              ? (currentBase === baseLabel)
              : (currentOption && row.option && currentOption.value === row.option.value)
          );
          return E.createElement(
            'button',
            {
              key: 'sr-' + idx + '-' + baseLabel,
              type: 'button',
              'data-testid': 'agy-prism-subrow',
              'data-active': isAct ? 'true' : 'false',
              className: 'agy-prism-subrow',
              onClick: function (ev) {
                ev.stopPropagation();
                blurActiveEditor();
                var target = isFam
                  ? pickOptionMatchingEffort(row.group, currentEffort)
                  : row.option;
                if (target) props.onPickOption(target);
                props.onBack();
              }
            },
            E.createElement(
              'span',
              { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0 } },
              renderModelBadge({ E: E, label: baseLabel, baseName: baseLabel, isOrchestrator: false, isSelected: isAct }),
              E.createElement('span', { 'data-ag-no-i18n': '1', className: 'truncate notranslate' }, baseLabel)
            ),
            isAct && rx && E.createElement(rx, { name: 'check', size: 15 })
          );
        })
      )
    );
  }

  function ModelSelectorShellView(props) {
    var E = props.E;
    var rx = props.rx;
    var effortGroup = props.effortGroup;
    var hasMultiEffort = Boolean(effortGroup && Array.isArray(effortGroup.efforts) && effortGroup.efforts.length > 1);
    var isOrch = Boolean(props.isOrchestratorSelected);
    var isBestOfN = Boolean(props.isBestOfN);

    function computeInitialView() {
      if (isBestOfN) return 'models';
      if (isOrch) return 'orchestrator';
      if (hasMultiEffort) return 'effort';
      return 'models';
    }

    var langBumpState = (0, E.useState)(0);
    var bumpLang = langBumpState[1];
    (0, E.useEffect)(function () {
      var onChg = function () { bumpLang(function (v) { return v + 1; }); };
      window.addEventListener('ag-i18n-change', onChg);
      return function () { window.removeEventListener('ag-i18n-change', onChg); };
    }, []);

    var viewState = (0, E.useState)(computeInitialView);
    var view = viewState[0];
    var setView = viewState[1];

    var previewEffState = (0, E.useState)(null);
    var previewEffort = previewEffState[0];
    var setPreviewEffort = previewEffState[1];

    var previewArchState = (0, E.useState)(null);
    var previewArchEffort = previewArchState[0];
    var setPreviewArchEffort = previewArchState[1];

    var previewEngState = (0, E.useState)(null);
    var previewEngEffort = previewEngState[0];
    var setPreviewEngEffort = previewEngState[1];

    // Enter/leave local orchestration immediately when its explicit toggle changes.
    (0, E.useEffect)(function () { setView(computeInitialView()); }, [isOrch, isBestOfN]);
    (0, E.useEffect)(function () {
      setPreviewEffort(null);
      setPreviewArchEffort(null);
      setPreviewEngEffort(null);
    }, [view, props.selectedModel]);

    var canReturnToEffort = !isBestOfN && (isOrch || hasMultiEffort);

    var refreshBtn = E.createElement(
      'button',
      {
        type: 'button',
        'data-testid': 'model-selector-header-refresh',
        'aria-label': t('Refresh models', '重新整理模型'),
        disabled: Boolean(props.isRefreshing),
        className: 'agy-prism-icon-btn',
        onClick: function (ev) {
          ev.stopPropagation();
          if (typeof props.onRefresh === 'function') props.onRefresh(ev);
        }
      },
      rx && E.createElement(rx, { name: 'refresh', size: 14, className: props.isRefreshing ? 'animate-spin' : '' })
    );

    if (view === 'pick-architect' && props.architect) {
      return E.createElement(
        'div',
        {
          'data-testid': 'agy-prism-selector-shell',
          'data-agy-prism-view': view,
          className: 'agy-prism-shell',
          onClick: function (ev) { ev.stopPropagation(); }
        },
        E.createElement(RoleSubPicker, {
          E: E,
          rx: rx,
          title: t('Select Architect model', '選擇架構師模型'),
          rows: props.architect.rows,
          activeOption: props.architect.activeOption,
          activeEffortGroup: props.architect.effortGroup,
          currentEffort: props.architect.currentEffort,
          allowDefault: Boolean(props.architect.allowDefault),
          isServerDefault: Boolean(props.architect.isServerDefault),
          onPickOption: props.architect.onPickOption,
          onBack: function () { setView('orchestrator'); }
        })
      );
    }

    if (view === 'pick-engineer' && props.engineer) {
      return E.createElement(
        'div',
        {
          'data-testid': 'agy-prism-selector-shell',
          'data-agy-prism-view': view,
          className: 'agy-prism-shell',
          onClick: function (ev) { ev.stopPropagation(); }
        },
        E.createElement(RoleSubPicker, {
          E: E,
          rx: rx,
          title: t('Select Engineer model', '選擇工程師模型'),
          rows: props.engineer.rows,
          activeOption: props.engineer.activeOption,
          activeEffortGroup: props.engineer.effortGroup,
          currentEffort: props.engineer.currentEffort,
          allowDefault: false,
          isServerDefault: false,
          onPickOption: props.engineer.onPickOption,
          onBack: function () { setView('orchestrator'); }
        })
      );
    }

    if (view === 'orchestrator' && (props.architect || props.engineer)) {
      var arch = props.architect || {};
      var eng = props.engineer || {};
      var archBase = arch.isServerDefault
        ? t('Default (Auto)', '預設（自動）')
        : stripEffortSuffix(arch.activeOption && arch.activeOption.label, arch.effortGroup) || 'Gemini Pro';
      var archProvider = arch.isServerDefault ? 'orchestrator' : detectProvider(archBase, archBase, false);
      var shownArchEffort = previewArchEffort || arch.currentEffort;
      var archOptShown = getEffortOption(arch.effortGroup && arch.effortGroup.byEffort, shownArchEffort) || arch.activeOption;
      var archEffLabel = arch.effortGroup && shownArchEffort
        ? resolveEffortLabel(arch.formatEffortLabel, shownArchEffort, archOptShown)
        : '';

      var engBase = stripEffortSuffix(eng.activeOption && eng.activeOption.label, eng.effortGroup) || 'Executor';
      var engProvider = detectProvider(engBase, engBase, false);
      var shownEngEffort = previewEngEffort || eng.currentEffort;
      var engOptShown = getEffortOption(eng.effortGroup && eng.effortGroup.byEffort, shownEngEffort) || eng.activeOption;
      var engEffLabel = eng.effortGroup && shownEngEffort
        ? resolveEffortLabel(eng.formatEffortLabel, shownEngEffort, engOptShown)
        : '';

      return E.createElement(
        'div',
        {
          'data-testid': 'agy-prism-selector-shell',
          'data-agy-prism-view': view,
          className: 'agy-prism-shell',
          onClick: function (ev) { ev.stopPropagation(); }
        },
        E.createElement(
          'div',
          { className: 'agy-prism-topbar' },
          E.createElement(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0 } },
            E.createElement('span', { className: 'agy-prism-provider-icon is-lg' }, renderProviderSvg(E, 'orchestrator', 19)),
            E.createElement('span', { 'data-ag-no-i18n': '1', className: 'notranslate', style: { fontSize: '14px', fontWeight: 700 } }, 'Orchestrator')
          ),
          E.createElement(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
            E.createElement(
              'button',
              {
                type: 'button',
                'data-testid': 'agy-prism-switch-model-btn',
                className: 'agy-prism-switch-btn',
                onClick: function (ev) {
                  ev.stopPropagation();
                  blurActiveEditor();
                  setView('models');
                }
              },
              E.createElement('span', null, t('Switch model', '切換模型')),
              rx && E.createElement(rx, { name: 'chevron_right', size: 14 })
            ),
            refreshBtn
          )
        ),
        E.createElement(
          'div',
          { className: 'agy-prism-orch-wrap' },
          E.createElement(
            'div',
            { 'data-testid': 'agy-prism-architect-card', className: 'agy-prism-role-card' },
            E.createElement(
              'div',
              { className: 'agy-prism-role-head' },
              E.createElement('span', { className: 'agy-prism-role-tag is-arch' }, t('Architect', '架構師')),
              E.createElement(
                'button',
                {
                  type: 'button',
                  'data-testid': 'agy-prism-pick-architect-btn',
                  className: 'agy-prism-role-picker-btn',
                  onClick: function (ev) {
                    ev.stopPropagation();
                    blurActiveEditor();
                    setView('pick-architect');
                  }
                },
                E.createElement('span', { className: 'agy-prism-provider-icon' }, renderProviderSvg(E, archProvider, 15)),
                E.createElement('span', { 'data-ag-no-i18n': '1', className: 'truncate notranslate', style: { flex: '1 1 auto' } }, archBase),
                rx && E.createElement(rx, { name: 'chevron_right', size: 14, style: { opacity: 0.7, flexShrink: 0 } })
              ),
              archEffLabel && E.createElement('span', { 'data-ag-no-i18n': '1', className: 'agy-prism-tier-pill notranslate' }, archEffLabel)
            ),
            arch.effortGroup && Array.isArray(arch.effortGroup.efforts) && arch.effortGroup.efforts.length > 1 && E.createElement(StarryResistanceSlider, {
              E: E,
              compact: true,
              sliderTestId: 'agy-prism-architect-slider',
              tickTestId: 'agy-prism-architect-tick',
              ariaLabel: t('Architect reasoning effort', '架構師推理等級'),
              effortGroup: arch.effortGroup,
              currentEffort: arch.currentEffort,
              formatEffortLabel: arch.formatEffortLabel,
              onPreviewEffort: setPreviewArchEffort,
              onPickOption: arch.onPickOption
            })
          ),
          E.createElement(
            'div',
            { 'data-testid': 'agy-prism-engineer-card', className: 'agy-prism-role-card' },
            E.createElement(
              'div',
              { className: 'agy-prism-role-head' },
              E.createElement('span', { className: 'agy-prism-role-tag is-eng' }, t('Engineer', '工程師')),
              E.createElement(
                'button',
                {
                  type: 'button',
                  'data-testid': 'agy-prism-pick-engineer-btn',
                  className: 'agy-prism-role-picker-btn',
                  onClick: function (ev) {
                    ev.stopPropagation();
                    blurActiveEditor();
                    setView('pick-engineer');
                  }
                },
                E.createElement('span', { className: 'agy-prism-provider-icon' }, renderProviderSvg(E, engProvider, 15)),
                E.createElement('span', { 'data-ag-no-i18n': '1', className: 'truncate notranslate', style: { flex: '1 1 auto' } }, engBase),
                rx && E.createElement(rx, { name: 'chevron_right', size: 14, style: { opacity: 0.7, flexShrink: 0 } })
              ),
              engEffLabel && E.createElement('span', { 'data-ag-no-i18n': '1', className: 'agy-prism-tier-pill notranslate' }, engEffLabel)
            ),
            eng.effortGroup && Array.isArray(eng.effortGroup.efforts) && eng.effortGroup.efforts.length > 1 && E.createElement(StarryResistanceSlider, {
              E: E,
              compact: true,
              sliderTestId: 'agy-prism-engineer-slider',
              tickTestId: 'agy-prism-engineer-tick',
              ariaLabel: t('Engineer reasoning effort', '工程師推理等級'),
              effortGroup: eng.effortGroup,
              currentEffort: eng.currentEffort,
              formatEffortLabel: eng.formatEffortLabel,
              onPreviewEffort: setPreviewEngEffort,
              onPickOption: eng.onPickOption
            })
          )
        )
      );
    }

    if (view === 'effort' && hasMultiEffort) {
      var shownEffort = previewEffort || props.currentEffort;
      var curOpt = getEffortOption(effortGroup.byEffort, shownEffort) || props.selectedModel;
      var activeEffLabel = resolveEffortLabel(props.formatEffortLabel, shownEffort, curOpt);
      var baseTitle = stripEffortSuffix(props.selectedModel && props.selectedModel.label, effortGroup);
      var provider = detectProvider(baseTitle, baseTitle, false);

      return E.createElement(
        'div',
        {
          'data-testid': 'agy-prism-selector-shell',
          'data-agy-prism-view': view,
          className: 'agy-prism-shell',
          onClick: function (ev) { ev.stopPropagation(); }
        },
        E.createElement(
          'div',
          { className: 'agy-prism-codex-card' },
          E.createElement(
            'div',
            { className: 'agy-prism-codex-head' },
            E.createElement(
              'span',
              { className: 'agy-prism-provider-icon is-lg', 'data-provider': provider, 'aria-hidden': 'true' },
              renderProviderSvg(E, provider, 22)
            ),
            E.createElement(
              'div',
              { className: 'agy-prism-codex-center' },
              E.createElement(
                'span',
                { 'data-testid': 'agy-prism-codex-effort-title', 'data-ag-no-i18n': '1', className: 'agy-prism-codex-effort notranslate' },
                activeEffLabel
              ),
              E.createElement(
                'button',
                {
                  type: 'button',
                  'data-testid': 'agy-prism-switch-model-btn',
                  className: 'agy-prism-switch-btn',
                  onClick: function (ev) {
                    ev.stopPropagation();
                    blurActiveEditor();
                    setView('models');
                  }
                },
                E.createElement('span', { 'data-ag-no-i18n': '1', className: 'truncate notranslate' }, baseTitle),
                rx && E.createElement(rx, { name: 'chevron_right', size: 14, style: { flexShrink: 0 } })
              )
            ),
            refreshBtn
          ),
          E.createElement(StarryResistanceSlider, {
            E: E,
            compact: false,
            sliderTestId: 'agy-prism-effort-slider',
            tickTestId: 'agy-prism-effort-tick',
            ariaLabel: t('Select reasoning effort', '選取推理強度'),
            effortGroup: effortGroup,
            currentEffort: props.currentEffort,
            formatEffortLabel: props.formatEffortLabel,
            onPreviewEffort: setPreviewEffort,
            onPickOption: props.setSelectedModel
          })
        )
      );
    }

    // 'models' view: clean list of models with provider icons on the left, NO slider!
    return E.createElement(
      'div',
      {
        'data-testid': 'agy-prism-selector-shell',
        'data-agy-prism-view': 'models',
        className: 'agy-prism-shell'
      },
      E.createElement(
        'div',
        { 'data-testid': 'model-selector-header', className: 'agy-prism-topbar' },
        canReturnToEffort
          ? E.createElement(
              'button',
              {
                type: 'button',
                'data-testid': 'agy-prism-back-to-effort-btn',
                className: 'agy-prism-back-btn',
                onClick: function (ev) {
                  ev.stopPropagation();
                  blurActiveEditor();
                  setView(isOrch ? 'orchestrator' : 'effort');
                }
              },
              rx && E.createElement(rx, { name: 'chevron_left', size: 16 }),
              E.createElement('span', null, isBestOfN ? t('Best of N Models', 'Best of N 模型') : t('Select model', '選取模型'))
            )
          : E.createElement(
              'span',
              { style: { paddingLeft: '4px', fontSize: '13px', fontWeight: 600, color: 'var(--agy-prism-muted)' } },
              isBestOfN ? t('Best of N Models', 'Best of N 模型') : t('Select model', '選取模型')
            ),
        refreshBtn
      ),
      typeof props.renderNativeModelList === 'function' ? props.renderNativeModelList() : null
    );
  }

  function renderModelSelectorShell(opts) {
    if (!opts || !opts.E) return null;
    ensureStyles();
    return opts.E.createElement(ModelSelectorShellView, opts);
  }

  function renderEffortDeck() {
    return null;
  }

  ensureStyles();

  window.__agyPrismModelSelector = {
    ensureStyles: ensureStyles,
    renderModelBadge: renderModelBadge,
    renderModelSelectorShell: renderModelSelectorShell,
    renderEffortDeck: renderEffortDeck,
    nearestNotchIndex: nearestNotchIndex,
    hysteresisTargetIndex: hysteresisTargetIndex,
    isKnobHit: isKnobHit
  };
}

__agyInitPrismModelSelector();

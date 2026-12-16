// ─────────────────────────────────────────────────────────
// AIM: the theme attributes every module window root carries
// ─────────────────────────────────────────────────────────

import { MODULE_ID } from "../constants.js";
import { effectiveMotion, normalizeAccent, resolveTheme } from "../core/actor-window.js";
import { RARITY_ORDER } from "../core/inventory.js";
import { isScRarityColorsActive, scRarityColor } from "../integrations/sc-rarity-colors.js";

/** Caps the OS and Foundry put on motion (#9). */
export function readMotionCaps() {
  return {
    reducedMotion: globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
    performanceLow: document.body.classList.contains("performance-low")
  };
}

/** Foundry resolves its application colour scheme (or the browser's) into a body class. */
export const schemeIsLight = () => document.body.classList.contains("theme-light");

/**
 * Re-runs `onChange` only when Foundry flips `theme-light` or `performance-low` on `<body>`, ignoring unrelated
 * body class changes.
 * @param {() => void} onChange
 * @returns {MutationObserver}
 */
export function observeBodyTheme(onChange) {
  let prev = `${schemeIsLight()}|${document.body.classList.contains("performance-low")}`;
  const observer = new MutationObserver(() => {
    const next = `${schemeIsLight()}|${document.body.classList.contains("performance-low")}`;
    if (next === prev) return;
    prev = next;
    onChange();
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  return observer;
}

/**
 * Theme, accent, density, motion and fonts as data attributes on a window root carrying `.aim-root`.
 * @param {HTMLElement} el
 * @param {{fonts?: boolean}} [options]  fonts as loaded with the page (the setting applies after a reload)
 */
export function stampTheme(el, { fonts } = {}) {
  if (!el) return;
  const get = (key) => game.settings.get(MODULE_ID, key);
  el.dataset.theme = resolveTheme(get("windowTheme"), schemeIsLight());
  el.dataset.accent = normalizeAccent(get("windowAccent"));
  el.dataset.density = get("windowDensity");
  el.dataset.motion = effectiveMotion(get("motionLevel"), readMotionCaps());
  el.dataset.fonts = (fonts ?? get("useWebFonts")) ? "web" : "system";
  // A colour SC - Item Rarity Colors gives a rarity replaces that --rarity-* token wherever the window shows rarity.
  const prevStamped = el._scRarities ?? [];
  if (!isScRarityColorsActive()) {
    for (const rarity of prevStamped) el.style.removeProperty(`--rarity-${rarity}`);
    el._scRarities = [];
    return;
  }
  const rarities = new Set([...RARITY_ORDER.filter(Boolean), ...Object.keys(globalThis.CONFIG?.DND5E?.itemRarity ?? {})]);
  const nextStamped = [];
  for (const rarity of rarities) {
    const color = scRarityColor(rarity);
    if (color) {
      el.style.setProperty(`--rarity-${rarity}`, color);
      nextStamped.push(rarity);
    } else {
      el.style.removeProperty(`--rarity-${rarity}`);
    }
  }
  for (const old of prevStamped) {
    if (!rarities.has(old)) el.style.removeProperty(`--rarity-${old}`);
  }
  el._scRarities = nextStamped;
}

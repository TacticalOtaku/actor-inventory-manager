// ─────────────────────────────────────────────────────────
// Actor Inventory Manager - Constants
// ─────────────────────────────────────────────────────────

export const MODULE_ID = "actor-inventory-manager";

export const FLAGS = Object.freeze({
  SLOT: "slot",
  EQUIPPED_AT: "equippedAt",
  TEMPLATE_ID: "paperdollTemplateId",
  CUSTOM_TEMPLATE: "paperdollCustomTemplate",
  TRADE_NEW: "tradeNew",
  LOADOUTS: "loadouts"
});

/**
 * Update option suppressing enforcement-hooks validation.
 * Internal: contract between EquipService and the hook. Do not use outside EquipService.
 */
export const AIM_EQUIP_OPTION = "aimEquip";

/** Called when a setting changes that every open inventory window has to redraw for. */
export const REFRESH_HOOK = `${MODULE_ID}.refresh`;

export const TEMPLATE_PRESETS = Object.freeze({
  DND_2024: "dnd2024",
  DND_2014: "dnd2014",
  BEAST: "beast",
  WAGON: "wagon",
  WAGON_TACK: "wagonTack",
  SHIP: "ship",
  SHIP_PORTS: "shipPorts",
  AIRSHIP: "airship",
  AIRSHIP_RIG: "airshipRig"
});

const RESERVED_TEMPLATE_SET = new Set([...Object.values(TEMPLATE_PRESETS), "custom"]);

/** Is this id reserved by a built-in preset (or the per-actor "custom" marker)? */
export function isReservedTemplateId(templateId) {
  return RESERVED_TEMPLATE_SET.has(templateId);
}

/** The illustrations a doll preset can stand on. */
export const FIGURES = Object.freeze(["human", "beast", "wagon", "ship", "airship"]);

export const SLOTS = Object.freeze({
  HEAD: "head",
  NECK: "neck",
  CLOAK: "cloak",
  ARMOR: "armor",
  HANDS: "hands",
  WAIST: "waist",
  FEET: "feet",
  RING_1: "ring1",
  RING_2: "ring2",
  MAIN_HAND: "mainHand",
  OFF_HAND: "offHand"
});

export const ENFORCEMENT_MODES = Object.freeze({
  BLOCK: "block",
  AUTO_SWAP: "auto_swap",
  WARN: "warn"
});

export const LOG_LEVELS = Object.freeze(["none", "error", "warn", "info", "debug", "trace"]);

export const ITEM_RARITY_COLORS = Object.freeze({
  common: "#7f8c8d",
  uncommon: "#27ae60",
  rare: "#2980b9",
  veryRare: "#8e44ad",
  legendary: "#d35400",
  artifact: "#c0392b"
});

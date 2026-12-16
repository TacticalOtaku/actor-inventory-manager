// ─────────────────────────────────────────────────────────
// Actor Inventory Manager - Weighty Containers Integration Adapter
// ─────────────────────────────────────────────────────────

import { num } from "../core/weight-calculator.js";
import { LOG } from "../foundry/logger.js";

export const WEIGHTY_CONTAINERS_MODULE_ID = "weighty-containers";

/**
 * Check if the Weighty Containers module is installed and active
 * @returns {boolean}
 */
export function isWeightyContainersActive() {
  return Boolean(globalThis.game?.modules?.get(WEIGHTY_CONTAINERS_MODULE_ID)?.active);
}

/**
 * Resolve the Weighty Containers public API (`apiVersion: 3` on `4.0.0+`).
 * @returns {Object|null}
 */
export function getWeightyContainersApi() {
  if (!isWeightyContainersActive()) return null;
  return globalThis.game?.modules?.get(WEIGHTY_CONTAINERS_MODULE_ID)?.api ?? null;
}

/**
 * Load and capacity for a container, straight from Weighty Containers.
 *
 * Only that module knows the adjusted load: it applies each container's weight
 * reduction and walks nested containers. Recomputing it here would drift.
 *
 * @param {Object} actor
 * @param {string} containerId
 * @returns {Object|null} see the module's `getContainerLoad`
 */
export function getContainerLoad(actor, containerId) {
  const api = getWeightyContainersApi();
  if (typeof api?.getContainerLoad !== "function") return null;
  try {
    return api.getContainerLoad(actor, containerId);
  } catch (err) {
    LOG.debug("Weighty Containers getContainerLoad failed", err);
    return null;
  }
}

/**
 * Get weight reduction percentage for a container
 * @param {Object} containerItem
 * @returns {number} 0 to 100
 */
export function getContainerWeightReductionPct(containerItem) {
  if (!containerItem) return 0;
  const api = getWeightyContainersApi();
  if (typeof api?.getReductionPct === "function") {
    try {
      return Math.min(100, Math.max(0, num(api.getReductionPct(containerItem), 0)));
    } catch (err) {
      LOG.debug("Weighty Containers getReductionPct failed, using flags", err);
    }
  }
  const flags = containerItem.flags?.[WEIGHTY_CONTAINERS_MODULE_ID] ?? {};
  const reduction = num(flags.reductionPct, 0);
  return Math.min(100, Math.max(0, Math.round(reduction)));
}

/**
 * How much of an item's weight its actor carries, from 0 to 1. Delegates to Weighty Containers (`getCarriedShare`)
 * when active; falls back only to checking weightless containers (`weightlessContents`) when the module is inactive.
 * @param {Object} actor
 * @param {Object} item
 * @returns {number}
 */
export function carriedShare(actor, item) {
  const api = getWeightyContainersApi();
  if (typeof api?.getCarriedShare === "function") {
    try {
      return Math.min(1, Math.max(0, num(api.getCarriedShare(actor, item), 1)));
    } catch (err) {
      LOG.debug("Weighty Containers getCarriedShare failed", err);
    }
  }
  for (let id = item?.system?.container, seen = new Set(); id && !seen.has(id); id = actor.items.get(id)?.system?.container) {
    seen.add(id);
    if (actor.items.get(id)?.system?.properties?.has?.("weightlessContents")) return 0;
  }
  return 1;
}

function localizeReason(key, data) {
  return globalThis.game?.i18n?.format?.(key, data) ?? key;
}

/**
 * Human-readable text for a Weighty Containers rejection code.
 * The module's validator returns a code ("type" | "subtype" | "property" |
 * "forbiddenProperty") together with the container's restrictions.
 * @param {string} code
 * @param {Object} containerItem
 * @param {Object} droppedItem
 * @param {Object} [restrictions]
 * @returns {string}
 */
function describeRejection(code, containerItem, droppedItem, restrictions = {}) {
  const container = containerItem?.name;
  const item = droppedItem?.name;
  const list = values => (Array.isArray(values) ? values.join(", ") : "");
  switch (code) {
    case "type":
      return localizeReason("AIM.containers.typeNotAllowed", { container, item, type: droppedItem?.type, allowed: list(restrictions.allowedTypes) });
    case "subtype":
      return localizeReason("AIM.containers.subtypeNotAllowed", { container, item, subtype: droppedItem?.system?.type?.value ?? "", allowed: list(restrictions.allowedSubtypes) });
    case "property":
      return localizeReason("AIM.containers.missingRequiredProperty", { container, item, property: list(restrictions.requiredProperties) });
    case "forbiddenProperty":
      return localizeReason("AIM.containers.forbiddenProperty", { container, item, property: list(restrictions.forbiddenProperties) });
    default:
      return localizeReason("AIM.containers.dropRejected", { container, item });
  }
}

/**
 * Validate moving an item into a container against Weighty Containers (`api.validateContainerRestrictions`).
 * @param {Object} containerItem
 * @param {Object} droppedItem
 * @returns {{ ok: boolean, code?: string, reason?: string }}
 */
export function validateContainerDrop(containerItem, droppedItem) {
  if (!containerItem || !droppedItem) return { ok: true };
  if (!isWeightyContainersActive()) return { ok: true };

  const api = getWeightyContainersApi();
  if (typeof api?.validateContainerRestrictions !== "function") return { ok: true };
  try {
    const result = api.validateContainerRestrictions(containerItem, droppedItem);
    if (result && typeof result.ok === "boolean") {
      if (result.ok) return { ok: true };
      return {
        ok: false,
        code: result.reason ?? null,
        reason: describeRejection(result.reason, containerItem, droppedItem, result.restrictions)
      };
    }
  } catch (err) {
    LOG.debug("Weighty Containers validation failed", err);
  }
  return { ok: true };
}

/**
 * Open Weighty Containers configuration dialog for a container item (`openRulesDialog` in WC 4.0.0+).
 * @param {Object} containerItem
 */
export async function openWeightyContainersDialog(containerItem) {
  if (!containerItem) return;
  if (!isWeightyContainersActive()) {
    ui.notifications?.warn(game.i18n.localize("AIM.containers.weightyInactive"));
    return;
  }

  const api = getWeightyContainersApi();
  if (typeof api?.openRulesDialog === "function") {
    return api.openRulesDialog(containerItem);
  }

  LOG.warn("Weighty Containers exposes no rules dialog; opening the item sheet instead", {
    apiVersion: api?.apiVersion ?? null
  });
  if (typeof containerItem.sheet?.render === "function") {
    containerItem.sheet.render({ force: true });
  }
}

/** Weighty Containers announces a container's rules change on its own hook. */
export const CONTAINER_RULES_HOOK = `${WEIGHTY_CONTAINERS_MODULE_ID}.updateContainerRules`;

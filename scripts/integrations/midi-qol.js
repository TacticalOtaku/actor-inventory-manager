// ─────────────────────────────────────────────────────────
// Actor Inventory Manager - midi-qol Integration Adapter
// ─────────────────────────────────────────────────────────

const MIDI_QOL_MODULE_ID = "midi-qol";

/** @returns {boolean} */
function isMidiQolActive() {
  return Boolean(globalThis.game?.modules?.get(MIDI_QOL_MODULE_ID)?.active);
}

/**
 * The activities a player picks from: those dnd5e lets them use (`activity.canUse`), without the ones midi-qol
 * marks «only for automation» (`midiProperties.automationOnly`, midi-qol 14), which midi runs itself.
 * @param {Object} item
 * @returns {Object[]}
 */
export function usableActivities(item) {
  return [...(item?.system?.activities ?? [])].filter((activity) => activity.canUse !== false && !automationOnly(activity));
}

/** Whether midi-qol runs this activity itself (`midiProperties.automationOnly`), so no list offers it to a player. */
export const automationOnly = (activity) => isMidiQolActive() && Boolean(activity?.midiProperties?.automationOnly);

/**
 * Resolve usable activities, respecting async `midi-qol.itemUseActivitySelect` filters when midi-qol is active.
 * @param {Object} item
 * @returns {Promise<Object[]>}
 */
export async function resolveUsableActivities(item) {
  const activities = usableActivities(item);
  if (!isMidiQolActive() || !activities.length) return activities;
  const listeners = globalThis.Hooks?.events?.["midi-qol.itemUseActivitySelect"] ?? [];
  if (listeners.length) {
    const ctx = { activities, item };
    for (const entry of [...listeners]) await entry.fn(ctx);
  }
  return activities;
}

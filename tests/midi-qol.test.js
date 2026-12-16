import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { automationOnly, resolveUsableActivities, usableActivities } from "../scripts/integrations/midi-qol.js";

afterEach(() => { delete globalThis.game; delete globalThis.Hooks; });

const item = { system: { activities: [
  { id: "use", canUse: true },
  { id: "auto", canUse: true, midiProperties: { automationOnly: true } },
  { id: "locked", canUse: false }
] } };

describe("activities offered to the player", () => {
  it("leave out what dnd5e forbids, and midi-qol's automation-only activities while midi-qol is active", () => {
    globalThis.game = { modules: new Map([["midi-qol", { active: true }]]) };
    assert.deepEqual(usableActivities(item).map((a) => a.id), ["use"]);
  });

  it("keep automation-only activities when midi-qol is off", () => {
    globalThis.game = { modules: new Map() };
    assert.deepEqual(usableActivities(item).map((a) => a.id), ["use", "auto"]);
  });

  it("tell an automation-only activity (for favorites) only while midi-qol is active", () => {
    const [, auto] = item.system.activities;
    globalThis.game = { modules: new Map([["midi-qol", { active: true }]]) };
    assert.deepEqual([automationOnly(auto), automationOnly(item.system.activities[0]), automationOnly(null)], [true, false, false]);
    globalThis.game = { modules: new Map() };
    assert.equal(automationOnly(auto), false);
  });

  it("awaits midi-qol.itemUseActivitySelect listeners when resolving activities asynchronously", async () => {
    globalThis.game = { modules: new Map([["midi-qol", { active: true }]]) };
    globalThis.Hooks = {
      events: {
        "midi-qol.itemUseActivitySelect": [{
          fn: async ({ activities }) => {
            await Promise.resolve();
            activities.splice(0, activities.length);
          }
        }]
      }
    };
    assert.deepEqual(await resolveUsableActivities(item), []);
  });
});

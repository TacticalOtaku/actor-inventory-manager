import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { ITEM_RARITY_COLORS } from "../scripts/constants.js";
import {
  SC_MODULE_ID,
  getRarityColor,
  hasRarityGlow,
  invalidateRarityColorCache,
  scRarityColor,
  scSchoolColor,
  styleScItemRows
} from "../scripts/integrations/sc-rarity-colors.js";

/** SC - Item Rarity Colors 3.0.x as a world sees it: one setting per rarity field, one for spell schools. */
function stubSc(values, { active = true } = {}) {
  const store = new Map(Object.entries(values).map(([key, value]) => [`${SC_MODULE_ID}.${key}`, value]));
  globalThis.game = {
    modules: new Map([[SC_MODULE_ID, { active }]]),
    settings: {
      settings: store,
      get: (moduleId, key) => store.get(`${moduleId}.${key}`)
    }
  };
}

afterEach(() => {
  delete globalThis.game;
  invalidateRarityColorCache();
});

describe("SC rarity colours", () => {
  it("reads <rarity>-item-color when the GM switched it on, for dnd5e's lowercased rarity too", () => {
    stubSc({ "veryRare-enable-item-color": true, "veryRare-item-color": "#123456" });
    assert.equal(getRarityColor("veryrare"), "#123456");
  });

  it("ignores a colour the GM left switched off and falls back to the module's colours", () => {
    stubSc({ "rare-enable-item-color": false, "rare-item-color": "#000000" });
    assert.equal(getRarityColor("rare"), ITEM_RARITY_COLORS.rare);
  });

  it("uses the inventory border colour when that is the only colour switched on", () => {
    stubSc({ "uncommon-enable-inventory-border-color": true, "uncommon-inventory-border-color": "#00ff00" });
    assert.equal(getRarityColor("uncommon"), "#00ff00");
  });

  it("takes the bright second stop of a gradient, and the icon border over both", () => {
    stubSc({ "artifact-enable-item-color": true, "artifact-item-color": "#3a0a0e", "artifact-gradient-option": true, "artifact-secondary-item-color": "#b3122a" });
    assert.equal(scRarityColor("artifact"), "#b3122a");
    stubSc({ "artifact-enable-item-color": true, "artifact-item-color": "#3a0a0e", "artifact-gradient-option": true, "artifact-secondary-item-color": "#b3122a",
      "artifact-enable-inventory-border-color": true, "artifact-inventory-border-color": "#ffcc00" });
    invalidateRarityColorCache();
    assert.equal(scRarityColor("artifact"), "#ffcc00");
  });

  it("ignores SC settings while SC is inactive", () => {
    stubSc({ "rare-enable-item-color": true, "rare-item-color": "#abcdef" }, { active: false });
    assert.equal(getRarityColor("rare"), ITEM_RARITY_COLORS.rare);
  });

  it("takes the glow from <rarity>-glow-option", () => {
    stubSc({ "uncommon-glow-option": true });
    assert.equal(hasRarityGlow("uncommon"), true);
    assert.equal(hasRarityGlow("rare"), false);
  });
});

describe("colours SC itself gives (the window keeps its palette otherwise)", () => {
  it("give a rarity's colour only when SC is on and the GM switched it on", () => {
    stubSc({ "rare-enable-item-color": true, "rare-item-color": "#ff00aa" });
    assert.equal(scRarityColor("rare"), "#ff00aa");
    stubSc({ "rare-enable-item-color": false, "rare-item-color": "#000000" });
    assert.equal(scRarityColor("rare"), null);
    stubSc({ "rare-enable-item-color": true, "rare-item-color": "#ff00aa" }, { active: false });
    assert.equal(scRarityColor("rare"), null);
  });

  it("respects SC 3.0.19 inventory border and gradient disable flags", () => {
    stubSc({
      "rare-enable-item-color": true,
      "rare-item-color": "#ff00aa",
      "rare-enable-inventory-borders": false,
      "rare-enable-inventory-gradient-effects": false
    });
    assert.equal(scRarityColor("rare"), null);
  });

  it("give no school colour when SC's school profile is left off", () => {
    const on = (color) => ({ "enable-item-color": true, "item-color": color });
    stubSc({ "spell-school-styles": { useLevelVariants: false, profiles: { school_evo: { "enable-item-color": false, "item-color": "#000000" } } } });
    assert.equal(scSchoolColor("evo"), null);
    assert.equal(scSchoolColor(null), null);
    stubSc({ "spell-school-styles": { useLevelVariants: true, profiles: { school_evo: on("#ff4400"), school_evo_lvl_3: on("#ffaa00") } } });
    assert.deepEqual([scSchoolColor("evo", 3), scSchoolColor("evo", 2)], ["#ffaa00", "#ff4400"]);
  });
});

describe("rows styled through SC's public API", () => {
  const rows = [{ parentElement: { dataset: { itemId: "ring" } } }, { parentElement: { dataset: { itemId: "gone" } } }];
  const root = { querySelectorAll: () => rows };
  const actor = { items: new Map([["ring", { id: "ring" }]]) };

  it("hands SC each row of a known item, targeting the inner img for image concealment", () => {
    const calls = [];
    globalThis.game = { modules: new Map([[SC_MODULE_ID, { active: true, api: { styleItemRow: (...args) => calls.push(args) } }]]) };
    styleScItemRows(root, actor);
    assert.deepEqual(calls, [[rows[0], actor.items.get("ring"), { imageSelector: ".aim-tile > img" }]]);
  });

  it("styles a single equipment or spells panel without scanning hidden panels", () => {
    const calls = [];
    globalThis.game = { modules: new Map([[SC_MODULE_ID, { active: true, api: { styleItemRow: (...args) => calls.push(args) } }]]) };
    const eqPanel = { dataset: { panel: "equipment" }, querySelectorAll: (sel) => { assert.equal(sel, "[data-item-id] > [data-row]"); return [rows[0]]; } };
    const ovPanel = { dataset: { panel: "overview" }, querySelectorAll: () => assert.fail("overview should not be scanned") };
    styleScItemRows(eqPanel, actor);
    styleScItemRows(ovPanel, actor);
    assert.equal(calls.length, 1);
  });

  it("does nothing without SC or with an SC that has no row API", () => {
    globalThis.game = { modules: new Map([[SC_MODULE_ID, { active: true }]]) };
    assert.doesNotThrow(() => styleScItemRows(root, actor));
    globalThis.game = { modules: new Map([[SC_MODULE_ID, { active: false, api: { styleItemRow: () => assert.fail("inactive") } }]]) };
    styleScItemRows(root, actor);
  });
});

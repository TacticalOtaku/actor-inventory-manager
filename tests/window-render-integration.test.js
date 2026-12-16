import assert from "node:assert/strict";
import { afterEach, beforeEach, it, mock } from "node:test";
import { setImmediate as turn } from "node:timers/promises";

// Foundry owns rendering; retain the real ActorWindow and its action/lifecycle wiring.
globalThis.foundry = { utils: { fromUuidSync: () => null }, applications: { api: {
  ApplicationV2: class {
    constructor() { this.rendered = true; this.calls = []; }
    render({ parts }) { this.calls.push(parts); return Promise.resolve(this); }
    async _prepareContext() { return {}; }
    _onClose() { this.rendered = false; }
  },
  HandlebarsApplicationMixin: (Base) => Base
} } };
const { ActorWindow } = await import("../scripts/ui/actor-window.js");

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.game = { user: { id: "gm", isGM: true }, settings: { get: () => false } };
});
afterEach(() => { mock.timers.reset(); delete globalThis.game; });

function window() {
  const app = new ActorWindow({ id: "a", uuid: "Actor.a", name: "Actor", type: "character", hasPlayerOwner: true });
  app.element = { querySelector: () => null, ownerDocument: { activeElement: null }, contains: () => false };
  return app;
}

it("an explicit HP action renders immediately during a rail effect hold", () => {
  const app = window();
  app._redraws.holdRail(1100);
  ActorWindow.DEFAULT_OPTIONS.actions.editHp.call(app);
  assert.equal(app.hpEditing, true);
  assert.deepEqual(app.calls, [["rail"]]);
  app._onClose({});
});

it("closing the actor window cancels its pending biography catch-up", async () => {
  const app = window();
  let editing = true;
  app.element.querySelector = (selector) => selector === "[data-bio-editor][open]" && editing ? {} : null;
  app.renderTrade();
  await turn();
  assert.deepEqual(app.calls, [["trade"]]);
  editing = false;
  app._redraws.resume();
  app._onClose({});
  mock.timers.tick(2000);
  await turn();
  assert.deepEqual(app.calls, [["trade"]]);
});


it("retains trade changes during an explicit Foundry render", async () => {
  const app = window();
  app.rendered = false;
  app.renderTrade();
  await turn();
  assert.deepEqual(app.calls, []);
  app.rendered = true;
  app._redraws.resume();
  mock.timers.tick(0);
  await turn();
  assert.deepEqual(app.calls, [["main", "trade"]]);
  app._onClose({});
});

it("prepares a rail update without visiting inventory rows, hidden blocks or the trade panel", async () => {
  const app = window();
  game.i18n = { localize: (key) => key, format: (key) => key };
  game.settings.get = (_, key) => ({
    hiddenRailBlocks: ["effects", "favorites"],
    hiddenTabs: ["spells", "effects"]
  })[key];
  app.actor.system = { attributes: { hp: { value: 10, max: 20 } }, spells: { spell1: { value: 1, max: 2 } } };
  app.actor.items = { some: () => true };
  app.trade.context = () => assert.fail("unexpected trade context");
  app._spells.buildFavoritesContext = () => assert.fail("unexpected favorites");
  app._effects.buildEffectsContext = () => assert.fail("unexpected effects");
  const ctx = await app._prepareContext({ parts: ["rail"] });
  assert.equal(ctx.rail.hpLabel, "AIM.window.hp.bloodied");
  assert.equal(ctx.blocks.spellSlots, true);
  assert.equal(ctx.linkSpells, false);
  assert.equal(ctx.linkEffects, false);
  assert.equal(ctx.tabs, undefined);
  assert.equal(ctx.inv, undefined);
  assert.equal(ctx.settings, undefined);
  assert.deepEqual(ctx.hpSteps.map((step) => step.step), [-5, -1, 1, 5]);
  app._onClose({});
});

it("keeps trade and inspector updates independent of the actor lists", async () => {
  const app = window();
  app.trade.context = () => ({ open: true });
  const trade = await app._prepareContext({ parts: ["trade"] });
  assert.equal(trade.trade.open, true);
  assert.equal(trade.rail, undefined);
  const inspector = await app._prepareContext({ parts: ["inspector"] });
  assert.equal(inspector.inspector, null);
  assert.equal(inspector.trade, undefined);
  app._onClose({});
});

it("prepares only the requested list when searching an already mounted panel", async () => {
  const app = window();
  app.actor.system = { favorites: [] };
  app.element.querySelector = (selector) => selector.includes(".aim-search") ? {} : null;
  app.trade.context = () => assert.fail("unexpected trade context");
  app._spells.buildSpellsContext = () => ({ count: 2 });
  const result = await app._prepareContext({ parts: ["main"], searchTab: "spells" });
  assert.equal(result.spells.count, 2);
  assert.equal(result.searchTab, "spells");
  assert.deepEqual(result.tabs, [{ id: "spells" }]);
  assert.equal(result.inv, undefined);
  assert.equal(result.bio, undefined);
  assert.equal(result.features, undefined);
  assert.equal(app.tab, "equipment");
  app._onClose({});
});

it("debounces each list independently and cancels pending searches on close", () => {
  const app = window();
  const tabs = [];
  app.render = ({ searchTab }) => tabs.push(searchTab);
  const search = (panel) => app._equipment.handleSearchInput({ value: "x", closest: () => ({ dataset: { panel } }) });
  search("features");
  search("spells");
  mock.timers.tick(120);
  assert.deepEqual(tabs, ["features", "spells"]);
  search("equipment");
  app._onClose({});
  mock.timers.tick(120);
  assert.equal(tabs.length, 2);
});

it("restores normal folds, sort and view when clearing a filtered tab", async () => {
  const app = window();
  const controller = app._equipment;
  let prefs = { equipment: { filters: [], sort: "price", view: "icons" }, spells: { filters: ["ritual"] } };
  game.settings.get = () => prefs;
  game.settings.set = async (_, key, next) => { assert.equal(key, "listPrefs"); prefs = next; };
  controller.listState("equipment").collapsed.add("loot");
  controller.queries.spells = "magic";
  controller.queries.equipment = "map";
  assert.equal(controller.listState("equipment").collapsed.has("loot"), false);
  prefs.equipment.filters.push("equipped");
  const input = { value: "map", focus: mock.fn() };
  const panel = { dataset: { panel: "equipment" }, querySelector: () => input };
  await controller.resetList({ closest: () => panel });
  assert.equal(input.value, "");
  assert.equal(input.focus.mock.callCount(), 1);
  assert.deepEqual(controller.listState("equipment").prefs, { filters: [], sort: "price", view: "icons" });
  assert.equal(controller.listState("equipment").collapsed.has("loot"), true);
  assert.equal(controller.queries.spells, "magic");
  assert.deepEqual(prefs.spells.filters, ["ritual"]);
  app._onClose({});
});

it("clears just the query on Escape and coalesces rapid search edits", () => {
  const app = window();
  const panel = { dataset: { panel: "features" } };
  const input = { value: "Arc", closest: () => panel, matches: () => true };
  const controller = app._equipment;
  controller.handleSearchInput(input);
  const event = { target: input, key: "Escape", preventDefault: mock.fn(), stopPropagation: mock.fn() };
  assert.equal(controller.handleKeydown(event), true);
  assert.equal(event.stopPropagation.mock.callCount(), 1);
  assert.equal(input.value, "");
  assert.equal(controller.queries.features, "");
  mock.timers.tick(120);
  assert.deepEqual(app.calls, [["main"]]);
  app._onClose({});
});

it("ends only the selected concentration and ignores a vanished effect or a read-only viewer", async () => {
  const app = window();
  const effect = { uuid: "Actor.a.ActiveEffect.first" };
  app._effects.measureEffects = () => {};
  app.actor.endConcentration = mock.fn();
  app._effects.effectFrom = async () => null;
  await app._rail.endConcentration({});
  app._effects.effectFrom = async () => effect;
  await app._rail.endConcentration({});
  game.user.isGM = false;
  await app._rail.endConcentration({});
  assert.deepEqual(app.actor.endConcentration.mock.calls.map((call) => call.arguments), [[effect]]);
  app._onClose({});
});

it("routes a direct save and Shift-check to the same ability and prevents observer rolls", () => {
  const app = window();
  const actions = ActorWindow.DEFAULT_OPTIONS.actions;
  app.actor.rollSavingThrow = mock.fn();
  app.actor.rollAbilityCheck = mock.fn();
  actions.rollSave.call(app, {}, { dataset: { key: "wis" } });
  actions.rollAbility.call(app, { shiftKey: true }, { dataset: { ability: "wis" } });
  actions.rollAbility.call(app, {}, { dataset: { ability: "str" } });
  game.user.isGM = false;
  actions.rollSave.call(app, {}, { dataset: { key: "dex" } });
  assert.deepEqual(app.actor.rollSavingThrow.mock.calls.map((call) => call.arguments[0].ability), ["wis", "wis"]);
  assert.equal(app.actor.rollAbilityCheck.mock.callCount(), 1);
  app._onClose({});
});

it("prepares only the active tab on full main renders and lazily hydrates stale tabs on switch", async () => {
  const app = window();
  game.i18n = { localize: (key) => key, format: (key) => key };
  game.settings.get = (_, key) => ({ hiddenTabs: [], motionLevel: "off" })[key];
  app.actor.items = [{ type: "spell" }];
  app.actor.system = { favorites: [] };
  app.trade.context = () => ({ open: false });
  app._rail.buildHeaderContext = () => ({});
  app._spells.prepWarning = () => null;
  app._equipment.buildDollContext = () => ({});
  app._equipment.buildContext = async () => ({ ok: true });
  let spellPrepared = 0;
  app._spells.buildSpellsContext = () => (++spellPrepared, { count: 1 });
  app._spells.buildFeaturesContext = () => assert.fail("unexpected features prepare");
  app._effects.buildOverviewContext = () => assert.fail("unexpected overview prepare");
  app._effects.buildBiographyContext = () => assert.fail("unexpected bio prepare");
  app._effects.buildEffectsContext = () => assert.fail("unexpected effects prepare");

  const first = await app._prepareContext({ parts: ["main"] });
  assert.equal(first.inv.ok, true);
  assert.equal(first.spells, undefined);
  assert.equal(first.bio, null);
  assert.equal(spellPrepared, 0);
  assert.equal(app._staleTabs.has("equipment"), false);
  assert.equal(app._staleTabs.has("spells"), true);

  app.element.dataset = { layout: "standard", motion: "off" };
  app.element.querySelector = (sel) => sel.includes('[data-tab="spells"]') || sel.includes('[data-tab="equipment"]') ? { setAttribute() {}, tabIndex: 0 } : null;
  app.element.querySelectorAll = () => [];
  assert.equal(app.switchTo("spells"), true);
  assert.deepEqual(app.calls, [["main"]]);

  await app._prepareContext({ parts: ["main"] });
  assert.equal(spellPrepared, 1);
  assert.equal(app._staleTabs.has("spells"), false);

  assert.equal(app.switchTo("equipment"), true);
  assert.equal(app.calls.length, 1);
  app._onClose({});
});

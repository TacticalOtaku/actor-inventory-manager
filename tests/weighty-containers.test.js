import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  WEIGHTY_CONTAINERS_MODULE_ID,
  carriedShare,
  getContainerLoad,
  getContainerWeightReductionPct,
  getWeightyContainersApi,
  isWeightyContainersActive,
  openWeightyContainersDialog,
  validateContainerDrop
} from "../scripts/integrations/weighty-containers.js";

/** Stand in for a Foundry runtime with Weighty Containers 4.0.0 (`apiVersion: 3`) active. */
function stubRuntime({ active = true, api = null } = {}) {
  globalThis.game = {
    modules: { get: id => (id === WEIGHTY_CONTAINERS_MODULE_ID ? { active, api } : undefined) },
    i18n: { format: (key, data) => `${key}:${JSON.stringify(data)}`, localize: key => key }
  };
}

afterEach(() => {
  delete globalThis.game;
  delete globalThis.Hooks;
});

describe("module detection", () => {
  it("reports inactive when the module is missing", () => {
    globalThis.game = { modules: { get: () => undefined } };
    assert.equal(isWeightyContainersActive(), false);
    assert.equal(getWeightyContainersApi(), null);
  });

  it("reads the public API exposed on game.modules (WC 4.0.0)", () => {
    const api = { apiVersion: 3, tag: "module-entry" };
    stubRuntime({ api });
    assert.equal(getWeightyContainersApi().tag, "module-entry");
  });
});

describe("weight reduction", () => {
  it("asks the module first", () => {
    stubRuntime({ api: { getReductionPct: () => 40 } });
    assert.equal(getContainerWeightReductionPct({ flags: {} }), 40);
  });

  it("reads the flag when the module offers no helper", () => {
    stubRuntime({ api: {} });
    const container = { flags: { [WEIGHTY_CONTAINERS_MODULE_ID]: { reductionPct: 25 } } };
    assert.equal(getContainerWeightReductionPct(container), 25);
  });

  it("clamps nonsense to a sane range", () => {
    stubRuntime({ api: {} });
    const mk = pct => ({ flags: { [WEIGHTY_CONTAINERS_MODULE_ID]: { reductionPct: pct } } });
    assert.equal(getContainerWeightReductionPct(mk(-10)), 0);
    assert.equal(getContainerWeightReductionPct(mk(500)), 100);
    assert.equal(getContainerWeightReductionPct(mk("nope")), 0);
  });

  it("survives a module helper that throws", () => {
    stubRuntime({ api: { getReductionPct: () => { throw new Error("boom"); } } });
    const container = { flags: { [WEIGHTY_CONTAINERS_MODULE_ID]: { reductionPct: 15 } } };
    assert.equal(getContainerWeightReductionPct(container), 15);
  });
});

describe("container load", () => {
  it("passes the module's numbers straight through", () => {
    const expected = { load: 10, capacity: 20, unit: "kg", pct: 50, isOver: false, hasCapacity: true };
    stubRuntime({ api: { getContainerLoad: () => expected } });
    assert.deepEqual(getContainerLoad({}, "bag"), expected);
  });

  it("returns null when the module is too old to provide it", () => {
    stubRuntime({ api: {} });
    assert.equal(getContainerLoad({}, "bag"), null);
  });

  it("returns null instead of propagating a module failure", () => {
    stubRuntime({ api: { getContainerLoad: () => { throw new Error("boom"); } } });
    assert.equal(getContainerLoad({}, "bag"), null);
  });
});

describe("drop validation", () => {
  it("allows everything when the module is inactive", () => {
    stubRuntime({ active: false });
    assert.deepEqual(validateContainerDrop({ name: "Bag" }, { name: "Sword" }), { ok: true });
  });

  it("delegates to the module's own validator", () => {
    stubRuntime({ api: { validateContainerRestrictions: () => ({ ok: false, reason: "type" }) } });
    const result = validateContainerDrop({ name: "Quiver" }, { name: "Sword", type: "weapon" });
    assert.equal(result.ok, false);
    assert.equal(result.code, "type");
    // The module returns a code; the player sees a sentence, not "type".
    assert.ok(result.reason.startsWith("AIM.containers.typeNotAllowed:"));
    assert.ok(result.reason.includes("Quiver"));
  });

  it("allows drops when WC v3 validator is unavailable or succeeds", () => {
    stubRuntime({ api: {} });
    assert.deepEqual(validateContainerDrop({ name: "Bag" }, { name: "Sword", type: "weapon" }), { ok: true });
  });
});

describe("rules dialog", () => {
  it("opens openRulesDialog from WC 4.0.0 apiVersion 3", async () => {
    const opened = [];
    stubRuntime({ api: { apiVersion: 3, openRulesDialog: async (item) => { opened.push(item.id); } } });
    await openWeightyContainersDialog({ id: "bag" });
    assert.deepEqual(opened, ["bag"]);
  });
});

describe("carried share", () => {
  const bag = (id, { container = null, weightless = false, reductionPct = 0 } = {}) => ({
    id, type: "container",
    system: { container, properties: new Set(weightless ? ["weightlessContents"] : []) },
    flags: { [WEIGHTY_CONTAINERS_MODULE_ID]: { reductionPct } }
  });
  const actorWith = (...items) => ({ items: new Map(items.map(item => [item.id, item])) });
  const rope = container => ({ id: "rope", type: "loot", system: { container } });

  it("counts only weightless bags without Weighty Containers", () => {
    globalThis.game = { modules: { get: () => undefined } };
    assert.equal(carriedShare(actorWith(bag("half", { reductionPct: 50 })), rope("half")), 1);
    assert.equal(carriedShare(actorWith(bag("holding", { weightless: true })), rope("holding")), 0);
    assert.equal(carriedShare(actorWith(), rope(null)), 1);
  });

  it("asks Weighty Containers when it answers, and keeps the answer between 0 and 1", () => {
    stubRuntime({ api: { getCarriedShare: (actor, item) => (item.id === "rope" ? 0.25 : 7) } });
    assert.equal(carriedShare(actorWith(), rope("any")), 0.25);
    assert.equal(carriedShare(actorWith(), { id: "x", system: {} }), 1);
  });
});

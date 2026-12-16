import test from "node:test";
import assert from "node:assert/strict";
import { handlePreUpdateItem } from "../scripts/foundry/enforcement-hooks.js";
import { canEditActor, canViewActor, isSupportedActor, isTradeActor } from "../scripts/core/actor-scope.js";
import { equipItemToSlot, unequipItem, toggleItemEquipped, toggleAttunement, setItemContainer, useItem } from "../scripts/ui/item-actions.js";
import { setActorPaperdollTemplate } from "../scripts/core/paperdoll-templates.js";
import { getActorEquippedMap, equipmentRuleEngine } from "../scripts/core/equipment-rules.js";

test("GM NPC equipment changes are untouched without accessing Foundry rules", () => {
  const actor = { type: "npc", documentName: "Actor", hasPlayerOwner: false };
  const changes = { "system.equipped": true };
  assert.equal(handlePreUpdateItem({ parent: actor }, changes, {}, "gm"), true);
  assert.deepEqual(changes, { "system.equipped": true });
});
test("player-owned NPCs remain supported while GM NPCs and groups are excluded", () => {
  assert.equal(isSupportedActor({ type: "npc", hasPlayerOwner: true }), true);
  assert.equal(isSupportedActor({ type: "npc", hasPlayerOwner: false }), false);
  assert.equal(isSupportedActor({ type: "group" }), false);
  assert.equal(isSupportedActor({ type: "encounter" }), false);
  assert.equal(isSupportedActor({ type: "faction" }), false);
  assert.equal(isSupportedActor({ type: "customGroup", system: { isGroup: true } }), false);
  assert.equal(isTradeActor({ type: "character", hasPlayerOwner: true, isToken: true }), false);
});
test("public item mutations and template assignment leave GM NPCs untouched", async () => {
  const actor = { type: "npc", documentName: "Actor", hasPlayerOwner: false };
  const item = { parent: actor, update() { assert.fail("NPC item was mutated"); }, use() { assert.fail("NPC item was used"); } };
  await equipItemToSlot(actor, item, "mainHand");
  await unequipItem(actor, item);
  await toggleItemEquipped(actor, item);
  await toggleAttunement(item);
  await setItemContainer(item, "bag");
  await useItem(item);
  await setActorPaperdollTemplate(actor, "custom", {});
});
test("NPCs without a player owner cannot open the actor window through the API or the constructor", async () => {
  globalThis.foundry = { applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: Base => Base } } };
  const { ActorWindow, openActorWindow, toggleActorWindow } = await import("../scripts/ui/actor-window.js");
  const actor = { type: "npc", hasPlayerOwner: false };
  assert.equal(openActorWindow(actor), null);
  assert.equal(toggleActorWindow(actor), null);
  assert.throws(() => new ActorWindow(actor), /unsupported/);
});
test("direct equipment rules do not impose paperdoll constraints on GM NPCs", () => {
  const actor = { type: "npc", hasPlayerOwner: false, items: new Map() };
  assert.equal(getActorEquippedMap(actor).size, 0);
  assert.equal(equipmentRuleEngine.validateEquip(actor, { name: "NPC weapon", type: "weapon", system: {} }, "not-a-paperdoll-slot").valid, true);
});


test("the inventory needs Observer to view and Owner to edit", () => {
  const permissions = { limited: ["LIMITED"], observer: ["LIMITED", "OBSERVER"], owner: ["LIMITED", "OBSERVER", "OWNER"] };
  const actor = { type: "character", hasPlayerOwner: true, testUserPermission: (user, level) => permissions[user.id].includes(level) };
  assert.equal(canViewActor(actor, { id: "limited" }), false);
  assert.equal(canViewActor(actor, { id: "observer" }), true);
  assert.equal(canEditActor(actor, { id: "observer" }), false);
  assert.equal(canEditActor(actor, { id: "owner" }), true);
  assert.equal(canEditActor(actor, { id: "limited", isGM: true }), true);
});

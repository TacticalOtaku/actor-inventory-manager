import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";

import { TradePanel, tradeRoles } from "../scripts/ui/trade.js";
import { emptyOffer } from "../scripts/trade/offers.js";

const giver = { id: "p1", isGM: false };
const receiver = { id: "p2", isGM: false };
const coOwner = { id: "p3", isGM: false };
const gm = { id: "gm", isGM: true };

function makeActor(id, owners) {
  const items = new Map([["rope", { id: "rope", system: { quantity: 5 } }]]);
  return { id, items, testUserPermission: (user) => owners.includes(user.id) };
}
const ana = makeActor("a", ["p1", "p3"]);
const bob = makeActor("b", ["p2"]);
let session;

function panelFor(actor) {
  const app = { actor, canEdit: true, renders: [], renderTrade() { this.renders.push("trade+main"); }, render({ parts }) { this.renders.push(parts.join("+")); } };
  return new TradePanel(app);
}

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  session = { id: "s", status: "open", actors: ["a", "b"], users: ["p1", "p2"], names: ["Ana", "Bob"], revision: 1, confirmed: [false, false], offers: [emptyOffer(), emptyOffer()] };
  globalThis.game = {
    user: giver,
    settings: { get: () => ({ sessions: [session], receipts: {} }) },
    i18n: { localize: (key) => key, format: (key) => key }
  };
});
afterEach(() => {
  mock.timers.reset();
  delete globalThis.game;
});

describe("trade roles", () => {
  it("let only the player who joined with the actor act, and only the giver offer in a gift", () => {
    assert.deepEqual(tradeRoles(session, ana, giver), { side: 0, acts: true, offers: true });
    assert.deepEqual(tradeRoles(session, ana, coOwner), { side: 0, acts: false, offers: false });
    assert.deepEqual(tradeRoles(session, ana, gm), { side: 0, acts: false, offers: false });
    session.kind = "gift";
    assert.deepEqual(tradeRoles(session, bob, receiver), { side: 1, acts: true, offers: false });
    assert.equal(tradeRoles(session, ana, giver).offers, true);
    session.status = "executing";
    assert.equal(tradeRoles(session, ana, giver).acts, false);
  });
});

describe("trade panel edits", () => {
  it("waits for the first receipt before sending the latest edit with the new revision", async (t) => {
    const sent = [];
    let receive;
    globalThis.Hooks = { on: (_, fn) => { receive = fn; }, off() {} };
    globalThis.foundry = { utils: { randomID: () => String(sent.length + 1) } };
    t.after(() => {
      delete globalThis.Hooks;
      delete globalThis.foundry;
    });
    const accept = (request) => {
      session.offers[0] = request.offer;
      session.revision++;
      receive({ receipts: { p1: { id: request.id } } });
    };
    game.users = new Map([[gm.id, { ...gm, active: true }]]);
    game.user = { ...giver, setFlag: async (_, key, value) => {
      const request = JSON.parse(value);
      sent.push(request);
      if (sent.length > 1) accept(request);
    } };
    const panel = panelFor({ ...ana, hasPlayerOwner: true });
    panel.offer(ana.items.get("rope"), 1);
    const pending = panel.draft.send();
    panel.step("rope", 1);
    panel.step("rope", 1);
    mock.timers.tick(1000);
    assert.equal(sent.length, 1);
    accept(sent[0]);
    await pending;
    assert.deepEqual(sent.map(r => [r.revision, r.offer.items[0].quantity]), [[1, 1], [2, 3]]);
    assert.equal(panel.draft.pending, false);
  });

  it("loads the new offer when consecutive trades have the same revision", () => {
    const panel = panelFor(ana);
    panel.offer(ana.items.get("rope"), 3);
    session = { ...session, id: "another", offers: [{ items: [], money: { gp: 2 } }, emptyOffer()] };
    panel.session();
    assert.equal(panel.draft.pending, false);
    assert.deepEqual(panel.draft.offer, { items: [], money: { gp: 2 } });
  });

  it("does not enumerate world actors for a closed idle panel", () => {
    game.settings.get = () => ({ sessions: [] });
    const panel = panelFor({ ...ana, type: "character", hasPlayerOwner: true });
    assert.deepEqual(panel.context(), { button: { invited: false }, open: false });
  });

  it("adds to the offer for the player who offers, within the stack", () => {
    const panel = panelFor(ana);
    panel.offer(ana.items.get("rope"), 3);
    panel.offer(ana.items.get("rope"), 4);
    assert.deepEqual(panel.draft.offer.items, [{ id: "rope", quantity: 5 }]);
    assert.equal(panel.draft.pending, true);
  });

  it("leaves the offer alone for a gift's receiver, a co-owner who did not join, and the GM", () => {
    session.kind = "gift";
    game.user = receiver;
    const receiving = panelFor(bob);
    receiving.offer(bob.items.get("rope"), 1);
    receiving.input({ dataset: { tradeCoin: "gp" }, value: "5", max: "" });
    assert.deepEqual(receiving.draft.offer, emptyOffer());
    for (const user of [coOwner, gm]) {
      game.user = user;
      const panel = panelFor(ana);
      panel.offer(ana.items.get("rope"), 1);
      panel.remove("rope");
      assert.deepEqual(panel.draft.offer, emptyOffer());
      assert.deepEqual(panel.app.renders, []);
    }
  });

  it("keeps an item while its quantity field is cleared, and caps typed coins by the purse", () => {
    const panel = panelFor(ana);
    panel.offer(ana.items.get("rope"), 2);
    panel.input({ dataset: { offerQty: "rope" }, value: "" });
    assert.deepEqual(panel.draft.offer.items, [{ id: "rope", quantity: 2 }]);
    panel.input({ dataset: { offerQty: "rope" }, value: "4" });
    assert.deepEqual(panel.draft.offer.items, [{ id: "rope", quantity: 4 }]);
    const coin = { dataset: { tradeCoin: "gp" }, value: "12", max: "10" };
    panel.input(coin);
    assert.deepEqual(panel.draft.offer.money, { gp: 10 });
    assert.equal(coin.value, 10);
    assert.equal(panel.app.renders.at(-1), "trade");
  });

  it("takes an item used up since it was offered out of the offer", () => {
    const panel = panelFor(ana);
    panel.offer(ana.items.get("rope"), 1);
    ana.items.delete("rope");
    try {
      panel.step("rope", 1);
      assert.deepEqual(panel.draft.offer.items, []);
    } finally {
      ana.items.set("rope", { id: "rope", system: { quantity: 5 } });
    }
  });

  it("confirms only for the player who acts, and never while an edit is waiting to be sent", async () => {
    const requests = [];
    const panel = panelFor(ana);
    panel.request = async (action, data) => { requests.push([action, data.revision]); };
    await panel.confirm(1);
    assert.deepEqual(requests, [["confirm", 1]]);
    panel.offer(ana.items.get("rope"), 1);
    await panel.confirm(1);
    game.user = coOwner;
    await panelFor(ana).confirm(1);
    assert.equal(requests.length, 1);
  });
});

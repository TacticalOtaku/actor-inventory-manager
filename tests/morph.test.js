import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { morph } from "../scripts/ui/morph.js";

beforeEach(() => { globalThis.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 }; });
afterEach(() => { delete globalThis.Node; });

const FORM_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT", "OPTION"]);

function makeDoc() {
  return { activeElement: null };
}

function makeText(doc, value) {
  const node = {
    nodeType: 3,
    nodeName: "#text",
    nodeValue: value,
    ownerDocument: doc,
    parentNode: null,
    dataset: {},
    isEqualNode: (other) => Boolean(other && other.nodeType === 3 && node.nodeValue === other.nodeValue),
    remove: () => {
      if (!node.parentNode) return;
      const list = node.parentNode.childNodes;
      const idx = list.indexOf(node);
      if (idx >= 0) list.splice(idx, 1);
      node.parentNode = null;
    }
  };
  return node;
}

function makeNode(doc, nodeName, { attrs = {}, checked, selected, value, type, children = [] } = {}) {
  const attributes = Object.entries(attrs).map(([name, val]) => ({ name, value: String(val) }));
  const syncDataset = () => {
    const out = {};
    for (const a of attributes) {
      if (a.name.startsWith("data-")) {
        const key = a.name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        out[key] = a.value;
      }
    }
    node.dataset = out;
  };
  const node = {
    nodeType: 1,
    nodeName,
    localName: nodeName.toLowerCase(),
    ownerDocument: doc,
    parentNode: null,
    attributes,
    dataset: {},
    id: attrs.id ?? "",
    childNodes: [],
    get firstChild() { return node.childNodes[0] ?? null; },
    get nextSibling() {
      if (!node.parentNode) return null;
      const siblings = node.parentNode.childNodes;
      return siblings[siblings.indexOf(node) + 1] ?? null;
    },
    matches: (sel) => sel.split(",").map((s) => s.trim().toUpperCase()).includes(nodeName),
    querySelectorAll: (sel) => {
      const want = new Set(sel.split(",").map((s) => s.trim().toUpperCase()));
      const out = [];
      const walk = (n) => {
        for (const c of n.childNodes) {
          if (want.has(c.nodeName)) out.push(c);
          if (c.childNodes) walk(c);
        }
      };
      walk(node);
      return out;
    },
    getAttribute: (name) => attributes.find((a) => a.name === name)?.value ?? null,
    hasAttribute: (name) => attributes.some((a) => a.name === name),
    setAttribute: (name, val) => {
      const existing = attributes.find((a) => a.name === name);
      if (existing) existing.value = String(val);
      else attributes.push({ name, value: String(val) });
      if (name === "id") node.id = String(val);
      syncDataset();
    },
    removeAttribute: (name) => {
      const idx = attributes.findIndex((a) => a.name === name);
      if (idx >= 0) attributes.splice(idx, 1);
      if (name === "id") node.id = "";
      syncDataset();
    },
    // Standard DOM isEqualNode compares markup/attributes only, ignoring live .checked/.selected/.value properties.
    isEqualNode: (other) => {
      if (!other || node.nodeName !== other.nodeName) return false;
      if (attributes.length !== other.attributes.length) return false;
      for (const a of attributes) {
        if (other.getAttribute(a.name) !== a.value) return false;
      }
      if (node.childNodes.length !== other.childNodes.length) return false;
      return node.childNodes.every((c, i) => c.isEqualNode(other.childNodes[i]));
    },
    contains: (target) => {
      for (let cur = target; cur; cur = cur.parentNode) if (cur === node) return true;
      return false;
    },
    insertBefore: (child, ref) => {
      if (child.parentNode) child.remove();
      child.parentNode = node;
      const idx = ref ? node.childNodes.indexOf(ref) : -1;
      if (idx >= 0) node.childNodes.splice(idx, 0, child);
      else node.childNodes.push(child);
      return child;
    },
    remove: () => {
      if (!node.parentNode) return;
      const list = node.parentNode.childNodes;
      const idx = list.indexOf(node);
      if (idx >= 0) list.splice(idx, 1);
      node.parentNode = null;
    },
    append: (...nodes) => {
      for (const c of nodes) {
        if (c.parentNode) c.remove();
        c.parentNode = node;
        node.childNodes.push(c);
      }
    },
    replaceWith: (other) => {
      const parent = node.parentNode;
      if (!parent) return;
      parent.insertBefore(other, node);
      node.remove();
    }
  };
  syncDataset();
  Object.defineProperty(node, "nextSibling", {
    get() {
      if (!node.parentNode) return null;
      const siblings = node.parentNode.childNodes;
      return siblings[siblings.indexOf(node) + 1] ?? null;
    }
  });
  for (const t of children) {
    if (t.nodeType === 3) {
      Object.defineProperty(t, "nextSibling", {
        get() {
          if (!t.parentNode) return null;
          const siblings = t.parentNode.childNodes;
          return siblings[siblings.indexOf(t) + 1] ?? null;
        }
      });
    }
  }
  if (checked !== undefined || nodeName === "INPUT") node.checked = Boolean(checked);
  if (selected !== undefined || nodeName === "OPTION") node.selected = Boolean(selected);
  if (value !== undefined || FORM_TAGS.has(nodeName)) node.value = value ?? "";
  if (type !== undefined) node.type = type;
  node.append(...children);
  return node;
}

describe("morph live form state", () => {
  it("reverts locally flipped checkbox and input values even when attributes match (isEqualNode)", () => {
    const doc = makeDoc();
    const fromCheck = makeNode(doc, "INPUT", { attrs: { type: "checkbox" }, type: "checkbox", checked: false });
    const fromInput = makeNode(doc, "INPUT", { attrs: { type: "text", value: "10" }, type: "text", value: "10" });
    const from = makeNode(doc, "DIV", { children: [fromCheck, fromInput] });

    // Local user changes rejected by server (attributes remain untouched)
    fromCheck.checked = true;
    fromInput.value = "999";

    const toCheck = makeNode(doc, "INPUT", { attrs: { type: "checkbox" }, type: "checkbox", checked: false });
    const toInput = makeNode(doc, "INPUT", { attrs: { type: "text", value: "10" }, type: "text", value: "10" });
    const to = makeNode(doc, "DIV", { children: [toCheck, toInput] });

    assert.equal(from.isEqualNode(to), true);
    morph(from, to);
    assert.equal(fromCheck.checked, false);
    assert.equal(fromInput.value, "10");
  });

  it("syncs select/option selection when reverted, while preserving an actively focused select", () => {
    const doc = makeDoc();
    const optA1 = makeNode(doc, "OPTION", { attrs: { value: "a" }, value: "a", selected: true });
    const optB1 = makeNode(doc, "OPTION", { attrs: { value: "b" }, value: "b", selected: false });
    const selectFrom = makeNode(doc, "SELECT", { value: "a", children: [optA1, optB1] });

    // User selected "b" before losing focus
    optA1.selected = false;
    optB1.selected = true;
    selectFrom.value = "b";

    const optA2 = makeNode(doc, "OPTION", { attrs: { value: "a" }, value: "a", selected: true });
    const optB2 = makeNode(doc, "OPTION", { attrs: { value: "b" }, value: "b", selected: false });
    const selectTo = makeNode(doc, "SELECT", { value: "a", children: [optA2, optB2] });

    // When select is focused, leave live selection untouched
    doc.activeElement = selectFrom;
    morph(selectFrom, selectTo);
    assert.equal(optB1.selected, true);

    // Once blurred, morph restores authoritative state despite equal DOM markup
    doc.activeElement = null;
    morph(selectFrom, selectTo);
    assert.equal(optA1.selected, true);
    assert.equal(optB1.selected, false);
    assert.equal(selectFrom.value, "a");
  });
});

describe("morph mixed keyed and unkeyed siblings", () => {
  it("preserves unkeyed siblings across whitespace when a keyed sibling is removed", () => {
    const doc = makeDoc();
    const toolbar = makeNode(doc, "DIV", { attrs: { "data-key": "toolbar", class: "aim-toolbar" } });
    const results = makeNode(doc, "DIV", { attrs: { "data-key": "results", class: "aim-results" } });
    const purse = makeNode(doc, "DIV", { attrs: { class: "aim-purse" } });
    const equip = makeNode(doc, "DIV", { attrs: { class: "aim-equip" } });
    const from = makeNode(doc, "DIV", {
      children: [toolbar, makeText(doc, "\n  "), results, makeText(doc, "\n\n  "), purse, makeText(doc, "\n  "), equip]
    });

    const to = makeNode(doc, "DIV", {
      children: [
        makeNode(doc, "DIV", { attrs: { "data-key": "toolbar", class: "aim-toolbar" } }),
        makeText(doc, "\n  "),
        makeNode(doc, "DIV", { attrs: { class: "aim-purse", "data-updated": "1" } }),
        makeText(doc, "\n  "),
        makeNode(doc, "DIV", { attrs: { class: "aim-equip", "data-updated": "2" } })
      ]
    });

    morph(from, to);
    const elements = from.childNodes.filter((n) => n.nodeType === 1);
    assert.deepEqual(elements, [toolbar, purse, equip]);
    assert.equal(purse.getAttribute("data-updated"), "1");
    assert.equal(equip.getAttribute("data-updated"), "2");
  });

  it("keeps keyed structural blocks intact when conditional keyed siblings toggle", () => {
    const doc = makeDoc();
    const lock = makeNode(doc, "DIV", { attrs: { "data-key": "trade-lock", class: "aim-trade-lock" } });
    const purse = makeNode(doc, "DIV", { attrs: { "data-key": "purse", class: "aim-purse" } });
    const equip = makeNode(doc, "DIV", { attrs: { "data-key": "equip", class: "aim-equip" } });
    const from = makeNode(doc, "DIV", { children: [lock, purse, equip] });

    const to = makeNode(doc, "DIV", {
      children: [
        makeNode(doc, "DIV", { attrs: { "data-key": "purse", class: "aim-purse" } }),
        makeNode(doc, "DIV", { attrs: { "data-key": "equip", class: "aim-equip" } })
      ]
    });

    morph(from, to);
    assert.deepEqual(from.childNodes, [purse, equip]);
  });
});

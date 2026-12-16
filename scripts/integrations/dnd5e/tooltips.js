// ─────────────────────────────────────────────────────────
// Actor Inventory Manager - DnD5e Integration (Tooltips & Damage Types)
// ─────────────────────────────────────────────────────────

import { attunementRequirement, isItemAttuned } from "../../core/attunement.js";
import { convertWeight, getSystemWeightUnit, num } from "../../core/weight-calculator.js";
import { concealsDetails, getDnd5eConfig, localizeOr, unitAbbreviation } from "./common.js";

/**
 * What a tooltip card shows for a document. Items use `system.getTooltipData()` (dnd5e 6.x; falls back to
 * `getCardData()`), read into numbers (to-hit, damage, save, armor, charges, weight, price, attunement), the
 * description and property pills; effects and rule pages bring dnd5e's `richTooltip()` HTML; anything else is its
 * name and type.
 * @returns {Promise<object|null>}
 */
export async function readCardData(doc) {
  if (!doc) return null;
  const config = getDnd5eConfig();
  const reader = typeof doc.system?.getTooltipData === "function"
    ? doc.system.getTooltipData
    : typeof doc.system?.getCardData === "function" ? doc.system.getCardData : null;
  if (doc.documentName === "Item" && reader) {
    // Unrevealed secrets stay out of hover cards for everyone, as in dnd5e's own tooltips; the sheet shows them.
    const data = await reader.call(doc.system, { secrets: false });
    const labels = data.labels ?? {};
    const stat = (key, value) => (value !== undefined && value !== null && String(value).trim() !== "" ? { key, value: String(value) } : null);
    const damages = (labels.damages ?? []).map((d) => ({ label: d.label ?? d.formula ?? "", formula: d.formula ?? "", types: String(d.damageType ?? "").split("|").filter(Boolean) }));
    const attunement = attunementRequirement(doc);
    const currency = config.currencies?.[data.price?.denomination];
    // Price and charges dnd5e already concealed; the bonuses in to-hit, damage, save and armor would still tell.
    const concealed = concealsDetails(doc);
    const stats = [
      concealed ? null : stat("toHit", labels.toHit),
      concealed ? null : stat("damage", damages.map((d) => d.label).join(", ")),
      concealed ? null : stat("save", labels.save),
      // dnd5e adds the magic bonus into armor.value.
      doc.system?.armor?.value && !concealed ? stat("armor", doc.system.armor.value) : null,
      data.uses?.max && !concealed ? stat("uses", `${num(data.uses.value, 0)} / ${num(data.uses.max, 0)}`) : null,
      // One item's weight, in the world's unit like the rows (dnd5e's card keeps the item's own unit).
      num(data.weight?.value, 0) ? stat("weight", `${Number(convertWeight(data.weight.value, data.weight.units || "lb", getSystemWeightUnit()).toFixed(2))} ${unitAbbreviation("weightUnits", getSystemWeightUnit())}`) : null,
      !concealed && num(data.price?.value, 0) ? stat("price", `${data.price.value} ${localizeOr(currency?.abbreviation, currency?.abbreviation ?? data.price.denomination ?? "")}`) : null,
      attunement ? stat("attunement", attunement) : null
    ].filter(Boolean);
    const description = typeof data.description === "string" ? data.description : (data.description?.value ?? "");
    const subtitle = Array.isArray(data.subtitle) ? data.subtitle.filter(Boolean).join(" • ") : (data.subtitle ?? "");
    const properties = [...(data.tags ?? []), ...(data.properties ?? [])]
      .map((p) => (typeof p === "string" ? p : p?.label ?? p?.text ?? ""))
      .filter(Boolean);
    const rawRarity = doc.system?.rarity ?? (doc.system?.rarities?.size ? [...doc.system.rarities][0] : null);
    return {
      kind: "item",
      name: data.name ?? data.item?.name ?? doc.name,
      img: data.img ?? data.item?.img ?? doc.img,
      subtitle,
      description,
      properties,
      stats,
      damages: concealed ? [] : damages,
      attuned: isItemAttuned(doc),
      school: doc.type === "spell" ? data.school ?? doc.system?.school ?? null : null,
      rarity: doc.type === "spell" ? null : (!concealed && rawRarity) || "common"
    };
  }
  const rich = doc.richTooltip ?? doc.system?.richTooltip;
  if (typeof rich === "function") {
    const tooltip = await rich.call(doc.richTooltip ? doc : doc.system);
    if (tooltip?.content) {
      const html = typeof tooltip.content === "string" ? tooltip.content : tooltip.content.outerHTML ?? "";
      return { kind: "rich", name: doc.name, img: doc.img ?? doc.src ?? null, subtitle: localizeOr(doc.constructor?.metadata?.label, ""), html };
    }
  }
  return { kind: "doc", name: doc.name, img: doc.img ?? null, subtitle: localizeOr(doc.constructor?.metadata?.label, "") };
}

/**
 * A damage type for its chip and card: label, colour (`color` is a Foundry Color in 5.3.3, shown as CSS) and the
 * rule page dnd5e links it to; a type the world or a module added may lack a colour.
 */
export function readDamageType(key) {
  const type = getDnd5eConfig().damageTypes?.[key];
  if (!type) return null;
  const color = type.color;
  const css = color === undefined || color === null ? null
    : typeof color === "string" ? color
      : typeof color.css === "string" ? color.css
        : Number.isFinite(Number(color)) ? `#${Number(color).toString(16).padStart(6, "0")}` : null;
  return { key, label: localizeOr(type.label, type.label ?? key), color: css, reference: type.reference ?? null };
}

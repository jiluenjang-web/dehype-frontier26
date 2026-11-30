import type { NeutralizationReason, NeutralizationTarget } from "./productAdapter";
import type { TaiwanRetailer } from "../shared/structuredOffers";
import { momoProductSummary } from "./momoProductAdapter";
import { pchomeProductSummary } from "./pchomeProductAdapter";
import { shopeeProductSummary } from "./shopeeProductAdapter";
import { visibleProductText } from "./taiwanProductReader";

const summarySelectors: Record<TaiwanRetailer, string> = {
  shopee: shopeeProductSummary, momo: momoProductSummary, pchome: pchomeProductSummary,
};
const titleSelectors: Record<TaiwanRetailer, string> = {
  shopee: 'h1[itemprop="name"], h1.auau1S, .product-briefing h1',
  momo: '[data-testid="goods-name-content"], .prdName, h1',
  pchome: '[data-regression="prod_info_name"], h1',
};

interface CopyPart {
  node: Text;
  original: string;
  value: string;
}

export interface TaiwanProductCopy {
  field: "name" | "description";
  value: string;
  parts: CopyPart[];
}

const descriptionSelectors: Record<TaiwanRetailer, string> = {
  shopee: '[itemprop="description"], [data-testid="product-description"]',
  momo: '[data-testid="goods-description"], [itemprop="description"]',
  pchome: '.c-blockCombine__list--prodSlogan, [itemprop="description"]',
};

export function readTaiwanProductCopy(root: HTMLElement, retailer: TaiwanRetailer): TaiwanProductCopy[] {
  // PChome applies a button role to the whole product briefing, including its plain-text title and description.
  const roleButton = retailer === "pchome" ? '[role="button"]:not(div.c-boxGrid__item--prodBriefingArea)' : '[role="button"]';
  const interactive = `a, button, ${roleButton}, [contenteditable]`;
  const fields = [
    ["name", titleSelectors[retailer], 300],
    ["description", descriptionSelectors[retailer], 600],
  ] as const;
  const copy: TaiwanProductCopy[] = [];
  for (const [field, selector, limit] of fields) {
    for (const element of root.querySelectorAll<HTMLElement>(selector)) {
      const bullets = field === "description" ? element.querySelectorAll(":scope > li") : [];
      const parts: CopyPart[] = [];
      let length = 0;
      for (const item of bullets.length ? bullets : [element]) {
        if (item.closest(interactive) || !visibleProductText(item)) continue;
        const nodes = Array.from(item.childNodes).filter(
          (node): node is Text => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()),
        );
        const node = nodes[0];
        if (nodes.length !== 1 || !node) continue;
        const original = node.data;
        const value = original.replace(/\s+/g, " ").trim();
        if (/https?:\/\/|www\.|\S@\S/i.test(value)) continue;
        if (length + value.length > limit) break;
        parts.push({ node, original, value });
        length += value.length + 1;
      }
      if (parts.length === 0) continue;
      copy.push({ field, value: parts.map(({ value }) => value).join("\n"), parts });
      break;
    }
  }
  return copy;
}

export function usableTaiwanRewrite(original: string, output: string | undefined): string | undefined {
  const value = output?.replace(/\s+/g, " ").trim();
  if (!value || value === original || value.length > 600 || /[<>]|https?:\/\/|www\.|\S@\S/i.test(value)) return undefined;
  // Keep model numbers, brand names in Latin script, and numeric specifications intact.
  const factsIn = (copy: string): string => (copy.normalize("NFKC").match(/[\d.,/+-]*\d[\d.,/+-]*|[a-z]+/gi) ?? []).sort().join(" ");
  return factsIn(value) === factsIn(original) ? value : undefined;
}

type Rule = { selector: string; reason: NeutralizationReason; match?: (element: HTMLElement) => boolean };
const text = (element: Element | null): string => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const cardOffer = (element: HTMLElement): boolean => /(?:刷|聯名)\s*(?:mo(?:mo)?卡|卡)|聯名卡|(?:登記|登錄).{0,12}(?:送|抽|回饋)/i.test(text(element));

const commonRules: Rule[] = [
  { selector: '[data-testid="voucher-card"], [data-testid="product-voucher"], [data-testid="product-shipping-promotion"]', reason: "promotion" },
  { selector: '[data-testid="countdown"], [data-testid="promotion-countdown"]', reason: "countdown" },
  { selector: '[data-testid="low-stock-badge"]', reason: "scarcity" },
  { selector: '[data-testid="bestseller-badge"], [data-testid="trending-badge"]', reason: "social-proof" },
];
const rules: Record<TaiwanRetailer, Rule[]> = {
  shopee: [
    { selector: '.mini-vouchers, [role="tooltip"]:has(.voucher-ticket-list__list), .product-shop-vouchers__voucher', reason: "promotion" },
    { selector: "p", reason: "promotion", match: (element) => /^券後價\s*[>›]?$/.test(text(element)) },
    { selector: "section:has(> h2), div:has(> h2)", reason: "upsell",
      match: (element) => text(element.querySelector(":scope > h2")) === "促銷組合" },
  ],
  momo: [
    { selector: '.prdPromotion li, .prdCoupon li, [data-testid="momo-promotion"]', reason: "promotion" },
    { selector: '.py-5 a[href*="/edm/"]', reason: "promotion", match: cardOffer },
    { selector: ".py-5 > div", reason: "promotion",
      match: (element) => /^(?:單品|商店|單店)?(?:優惠券|折價券|抵用券)[\s:：]/.test(text(element)) },
  ],
  pchome: [
    { selector: '[data-regression="prod_promotions"], [data-regression="prod_discount"], [data-regression="prod_coupon"]', reason: "promotion" },
    { selector: '[data-regression="prod_info_payment"] a', reason: "promotion", match: cardOffer },
    { selector: '[data-regression="prod_discount_title"], [data-regression="prod_promoItem"]', reason: "promotion" },
  ],
};

const purchaseAction = /購物[車袋]|結帳|立即購買|直接購買|立即訂購|到貨通知|add to (?:cart|bag)|buy now|checkout/i;
const facts = 'h1, form, input, select, textarea, [role="radio"], [role="radiogroup"], [aria-pressed="true"], [aria-selected="true"], [itemprop="price"], .pyzxvq, .selection-box-selected, .selection-box-unselected, .product-variation, [data-testid="goods-info"], [data-testid="price-primary-row"], .primary-price, .c-detailCol__specItem--prodSpec, [data-regression="prod_price"], [data-regression^="product_button_"]';
const controls = 'button, a, [role="button"], [aria-label], [title]';

export function findTaiwanNeutralRoot(document: Document, retailer: TaiwanRetailer): HTMLElement | undefined {
  return document.querySelector<HTMLElement>(summarySelectors[retailer]) ??
    document.querySelector<HTMLElement>("main") ?? undefined;
}

export function findTaiwanNeutralizationTargets(root: HTMLElement, retailer: TaiwanRetailer): NeutralizationTarget[] {
  const targets = new Map<HTMLElement, NeutralizationReason>();
  for (const { selector, reason, match } of [...rules[retailer], ...commonRules]) {
    for (const element of root.querySelectorAll<HTMLElement>(selector)) {
      if (targets.has(element) || (match && !match(element))) continue;
      if (element.matches(facts) || element.querySelector(facts) || /不適用(?:折價券|優惠券|抵用券)/.test(text(element))) continue;
      if (element.closest('form, [role="radiogroup"], [aria-hidden="true"], [hidden]')) continue;
      const actions = [...(element.matches(controls) ? [element] : []), ...element.querySelectorAll(controls)];
      if (actions.some((action) => purchaseAction.test(
        [text(action), action.getAttribute("aria-label"), action.getAttribute("title")].join(" "),
      ))) continue;
      targets.set(element, reason);
    }
  }
  return Array.from(targets, ([element, reason]): NeutralizationTarget => ({
    element, reason, action: "suppress", presentation: "hidden-container",
  })).filter(({ element }) => {
    for (let parent = element.parentElement; parent && parent !== root; parent = parent.parentElement) {
      if (targets.has(parent)) return false;
    }
    return true;
  });
}

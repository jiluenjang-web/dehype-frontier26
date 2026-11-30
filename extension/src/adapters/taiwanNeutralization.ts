import type { NeutralizationReason, NeutralizationTarget } from "./productAdapter";
import type { TaiwanRetailer } from "../shared/structuredOffers";
import { momoProductSummary } from "./momoProductAdapter";
import { pchomeProductSummary } from "./pchomeProductAdapter";
import { shopeeProductSummary } from "./shopeeProductAdapter";

const summarySelectors: Record<TaiwanRetailer, string> = {
  shopee: shopeeProductSummary, momo: momoProductSummary, pchome: pchomeProductSummary,
};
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
const facts = 'h1, form, input, select, textarea, [role="radio"], [role="radiogroup"], [aria-pressed="true"], [aria-selected="true"], [itemprop="price"], .pyzxvq, .selection-box-selected, .selection-box-unselected, .product-variation, [data-testid="goods-info"], [data-testid="price-primary-row"], [data-regression="prod_price"], [data-regression^="product_button_"]';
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

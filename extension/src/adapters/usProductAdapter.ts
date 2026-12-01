import { cleanAuditText, MAX_AUDIT_LINES, type AuditSnapshot } from "../shared/promotionAudit";
import { parseMarketplacePrice } from "../shared/priceComparison";
import type { UsRetailer } from "../shared/retailers";
import { visibleProductText, visibleProductTextWithAmazonBuyBox } from "./taiwanProductReader";

export const usProductSummary = { amazon: "#dp, #dp-container", ebay: "main" };
export const usProductTitles = { amazon: "#title #productTitle, #productTitle:not(input)", ebay: "h1.x-item-title__mainTitle, .x-item-title h1" };

// The product summary shows the active offer. The buy box can list several offers at once.
const amazonCurrent = [
  '#corePriceDisplay_desktop_feature_div .a-price.priceToPay:not(.a-text-price)',
  '#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen',
  '#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen, #price_inside_buybox, #priceblock_ourprice, #priceblock_dealprice',
  'form#addToCart .a-price.priceToPay:not(.a-text-price) .a-offscreen, form#addToCart #newBuyBoxPrice',
];
// eBay may append “or Best Offer” to the primary price container.
const ebayCurrent = [
  '.x-price-primary .x-price-primary__price',
  '.x-price-primary',
];
const offerSelectors = {
  amazon: '#couponFeature .couponLabelText, #couponText, #corePriceDisplay_desktop_feature_div .savingsPercentage, #corePrice_feature_div .savingsPercentage',
  ebay: '.x-price-transparency--discount, .x-coupon .ux-textspans, .x-deals .ux-textspans',
};

function firstPrice(root: Element, retailer: UsRetailer) {
  const selectors = retailer === "amazon" ? amazonCurrent : ebayCurrent;
  const readPriceText = retailer === "amazon" ? visibleProductTextWithAmazonBuyBox : visibleProductText;
  for (const selector of selectors) {
    const prices = [...root.querySelectorAll(selector)].flatMap((element) => {
      if (element.closest('del, s, .a-text-strike, .a-text-price:not(.a-price)')) return [];
      const text = readPriceText(element);
      if (!text) return [];
      const announced = retailer === "amazon" && element.matches(".a-price")
        ? element.querySelector(".a-offscreen") : null;
      const price = (announced && parseMarketplacePrice(readPriceText(announced))) || parseMarketplacePrice(text);
      return price ? [price] : [];
    });
    const distinct = new Map(prices.map((price) => [`${price.currency} ${price.price}`, price]));
    if (distinct.size > 0) return distinct.size === 1 ? distinct.values().next().value : undefined;
  }
  return undefined;
}

function readAmazonVariantLabels(root: Element): string[] {
  const rows = [...root.querySelectorAll('[id^="inline-twister-row-"]')];
  if (!rows.length) return [...root.querySelectorAll('#twister .selection, .inline-twister-dim-title-value, [id^="variation_"] .selection, #twister [aria-checked="true"]')].map(visibleProductText);
  return rows.map((row) => {
    const selected = row.querySelector('.inline-twister-swatch [role="radio"][aria-checked="true"]');
    const image = selected?.closest('.inline-twister-swatch')?.querySelector('img.swatch-image[alt]');
    const label = cleanAuditText(image?.getAttribute('alt') ?? "");
    if (label) return label;
    const heading = row.querySelector('.inline-twister-dim-title-value');
    return heading ? visibleProductText(heading) : "";
  });
}

export function extractUsProductPreview(document: Document, retailer: UsRetailer, includeOffers = true): AuditSnapshot {
  const root = document.querySelector(usProductSummary[retailer]);
  const product = [...root?.querySelectorAll(usProductTitles[retailer]) ?? []].map(visibleProductText).find(Boolean);
  if (!root || !product) throw new Error(`Open a fully loaded ${retailer === "amazon" ? "Amazon" : "eBay"} product page.`);
  const auctionOnly = retailer === "ebay" && Boolean(root.querySelector('.x-bid-action, #bidBtn_btn_1')) &&
    !root.querySelector('#binBtn_btn_1, .x-bin-action');
  const current = auctionOnly ? undefined : firstPrice(root, retailer);
  const selections = retailer === "amazon" ? readAmazonVariantLabels(root)
    : [...root.querySelectorAll('.x-msku-evo .listbox-button__text, .x-msku-evo .listbox-button__control .btn__text, .x-msku-evo [role="option"][aria-selected="true"]')].map(visibleProductText);
  const variant = [...new Set(selections
    .map((value) => value.replace(/\s*selected$/i, "").trim()).filter((value) => value && !/^(?:select|choose)(?:\b|…)/i.test(value)))].join(" · ");
  const offers = includeOffers ? [...root.querySelectorAll(offerSelectors[retailer])]
    .map(visibleProductText).filter(Boolean).slice(0, MAX_AUDIT_LINES) : [];
  const reference = includeOffers && current ? referencePrice(root, retailer, current.currency) : undefined;
  return {
    product, ...(variant && { variant }), ...(current && { currentPrice: current.priceStr }),
    ...(current && reference && { prices: { current: current.priceStr, reference: reference.priceStr } }),
    lines: [...new Set(offers)].map((text) => ({ role: "claim", text: /^[-−]\d+\s*%$/.test(text) ? `${text} discount` : text })),
  };
}

function referencePrice(root: Element, retailer: UsRetailer, currency: string) {
  const selector = retailer === "amazon"
    ? '#corePriceDisplay_desktop_feature_div .a-text-price .a-offscreen, #corePrice_feature_div .a-text-price .a-offscreen'
    : '.x-price-transparency--discount';
  return [...root.querySelectorAll(selector)].map((element) => {
    const value = visibleProductText(element).replace(/^Was\s+/i, "").replace(/\s*\([^)]*off\)\s*$/i, "");
    return parseMarketplacePrice(value);
  }).find((price) => price?.currency === currency);
}

export function readEbayItemSpecifics(root: HTMLElement): string | undefined {
  const facts = new Set<string>();
  for (const label of root.querySelectorAll('.ux-layout-section-evo__item--description-list dt')) {
    const key = visibleProductText(label);
    if (!/^(?:brand|type|color|material|capacity|size|model|condition|style|features|shape|metal type|drinkware type)$/i.test(key)) continue;
    const value = label.nextElementSibling?.matches('dd') ? label.nextElementSibling
      : label.parentElement?.querySelector(':scope > dd');
    if (!value) continue;
    const raw = visibleProductText(value);
    const fact = /^condition$/i.test(key) ? raw.split(/:\s/, 1)[0] : raw.slice(0, 100);
    if (fact && !/^(?:does not apply|not applicable|n\/a|[-–])$/i.test(fact)) facts.add(`${key}: ${fact}`);
  }
  return facts.size ? [...facts].slice(0, 6).join("\n") : undefined;
}

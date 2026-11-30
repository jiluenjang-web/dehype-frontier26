import { parseTaiwanProductUrl, readTaiwanProduct, visibleProductText } from "./taiwanProductReader";

export const shopeeProductSummary = '.product-briefing, section.card:has(h1.auau1S), [itemtype$="/Product"]';
const voucherDetails = '.voucher-ticket-list__list [data-testid="voucher-card"]';

export function isShopeeOrigin(url: URL): boolean {
  return url.hostname === "shopee.tw" || url.hostname === "www.shopee.tw";
}

export function isShopeeProductPage(pageUrl: string): boolean {
  const url = parseTaiwanProductUrl(pageUrl);
  return url !== null && isShopeeOrigin(url) &&
    /^\/(?:product\/\d+\/\d+|[^/]+-i\.\d+\.\d+)\/?$/.test(url.pathname);
}

export function extractShopeeProductPreview(document: Document, includeOffers = true) {
  const summary = includeOffers ? document.querySelector(shopeeProductSummary) : null;
  const details = Array.from(summary?.querySelectorAll(voucherDetails) ?? []);
  const hasVisibleDetails = details.some((card) => {
    const subtitle = card.querySelector('[data-testid="vcSubtitle"]');
    return subtitle ? Boolean(visibleProductText(subtitle)) : false;
  });
  return readTaiwanProduct(document, "shopee", {
    summary: shopeeProductSummary,
    headings: "h1",
    selectedVariants: 'button.selection-box-selected, .product-variation[aria-pressed="true"], .product-variation--selected, [role="radiogroup"] [aria-checked="true"]',
    prices: '.pyzxvq, [itemprop="price"], [data-testid="price"]',
    offerCards: [
      voucherDetails, ".voucher-ticket", ".product-shop-vouchers__voucher",
      ...(!hasVisibleDetails ? [".mini-vouchers .mini-voucher-with-popover"] : []),
    ],
    offerHeading: (element) =>
      element.closest(".voucher-ticket-list")?.querySelector(".voucher-ticket-list__header") ??
      element.closest(".mini-vouchers")?.querySelector(".mini-vouchers__label"),
    readSummaryLines: true,
  }, includeOffers);
}

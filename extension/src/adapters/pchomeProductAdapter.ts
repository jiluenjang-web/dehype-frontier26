import { parseTaiwanProductUrl, readTaiwanProduct } from "./taiwanProductReader";

export const pchomeProductSummary = '[data-regression="prod_info"], [itemtype$="/Product"], [data-testid="product-summary"]';

export function isPchomeOrigin(url: URL): boolean {
  return url.hostname === "24h.pchome.com.tw";
}

export function isPchomeProductPage(pageUrl: string): boolean {
  const url = parseTaiwanProductUrl(pageUrl);
  return url !== null && isPchomeOrigin(url) && /^\/prod\/[A-Z0-9]+-[A-Z0-9]+\/?$/i.test(url.pathname);
}

export function extractPchomeProductPreview(document: Document, includeOffers = true) {
  return readTaiwanProduct(document, "pchome", {
    summary: pchomeProductSummary,
    headings: '[data-regression="prod_info_name"], h1',
    selectedVariants: '[role="radiogroup"] [aria-checked="true"], [data-testid="product-variant"][aria-selected="true"], .c-detailCol__specItem--prodSpec button:has(.btn__outLine--grayDarkestSelect.is-active)',
    prices: '[data-regression="prod_redPrice"], [itemprop="price"], [data-testid="price"]',
    offerCards: [
      '[data-regression="prod_promoItem"]', '[data-regression="prod_discount_title"]',
      '[data-regression="prod_coupon"]', '[data-regression="prod_info_payment"] a',
    ],
  }, includeOffers);
}

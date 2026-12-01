import { parseTaiwanProductUrl, readTaiwanProduct } from "./taiwanProductReader";

export const momoProductSummary = 'div:has(> [data-testid="goods-info"]), #goodsDetail, .goodsDetail, .prdDetail, [itemtype$="/Product"], [data-testid="product-summary"]';

export function isMomoOrigin(url: URL): boolean {
  return url.hostname === "www.momoshop.com.tw" || url.hostname === "m.momoshop.com.tw";
}

export function isMomoProductPage(pageUrl: string): boolean {
  const url = parseTaiwanProductUrl(pageUrl);
  if (!url || !isMomoOrigin(url)) return false;
  if (url.hostname === "www.momoshop.com.tw" && /^\/product\/\d+\/?$/.test(url.pathname)) return true;
  const path = url.hostname === "www.momoshop.com.tw" ? "/goods/GoodsDetail.jsp" : "/goods.momo";
  return url.pathname === path && /^\d+$/.test(url.searchParams.get("i_code") ?? "");
}

export function extractMomoProductPreview(document: Document, includeOffers = true) {
  return readTaiwanProduct(document, "momo", {
    summary: momoProductSummary,
    headings: '[data-testid="goods-name-content"], h1, .prdName',
    selectedVariants: '[role="radiogroup"] [aria-checked="true"], .prdSpec [aria-pressed="true"], [data-testid="product-variant"][aria-selected="true"], .prdSpec select option:checked, button[data-testid^="spec-button-"]:has(> [style*="/prdSelect.png"])',
    prices: '.primary-price, [data-testid="price-primary-row"] .font-price, [itemprop="price"], [data-testid="price"], .prdPrice .price',
    barePriceInTwd: true,
    offerCards: [".prdPromotion li", ".prdCoupon li", '[data-testid="momo-promotion"]', '.py-5 .flex-1 > span', '.py-5 a[href*="/edm/"]'],
    readSummaryLines: true,
  }, includeOffers);
}

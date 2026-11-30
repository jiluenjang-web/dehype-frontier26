import type { AuditSnapshot } from "../shared/promotionAudit";
import { isUsRetailer, type Retailer } from "../shared/retailers";
import { taiwanProductIdentity, taiwanSearchRetailerForOrigin } from "../shared/taiwanPriceSearch";
import { extractUsProductPreview } from "./usProductAdapter";
import { extractShopeeProductPreview, isShopeeProductPage } from "./shopeeProductAdapter";
import { extractMomoProductPreview, isMomoProductPage } from "./momoProductAdapter";
import { extractPchomeProductPreview, isPchomeProductPage } from "./pchomeProductAdapter";
import { TemuProductAdapter } from "./temuProductAdapter";

interface PromotionPageAdapter {
  isSupportedPage(url: string): boolean;
  extractPromotionSnapshot(document: Document, url: string, includeOffers?: boolean): AuditSnapshot;
}

export const temuProductAdapter = new TemuProductAdapter();

const adapters: PromotionPageAdapter[] = [
  temuProductAdapter,
  {
    isSupportedPage: isShopeeProductPage,
    extractPromotionSnapshot: (document, _url, includeOffers) => extractShopeeProductPreview(document, includeOffers),
  },
  { isSupportedPage: isMomoProductPage, extractPromotionSnapshot: (document, _url, includeOffers) => extractMomoProductPreview(document, includeOffers) },
  { isSupportedPage: isPchomeProductPage, extractPromotionSnapshot: (document, _url, includeOffers) => extractPchomeProductPreview(document, includeOffers) },
];

export function isSupportedRetailOrigin(pageUrl: string): boolean {
  return taiwanSearchRetailerForOrigin(pageUrl) !== undefined;
}

export function productPageRetailer(url: string): Retailer | undefined {
  if (isShopeeProductPage(url)) return "shopee";
  if (isMomoProductPage(url)) return "momo";
  if (isPchomeProductPage(url)) return "pchome";
  const identity = taiwanProductIdentity(url);
  return identity && isUsRetailer(identity.retailer) ? identity.retailer : undefined;
}

export function readPromotionPage(document: Document, url: string, includeOffers = true): AuditSnapshot {
  const retailer = productPageRetailer(url);
  if (retailer && isUsRetailer(retailer)) return extractUsProductPreview(document, retailer, includeOffers);
  const adapter = adapters.find((candidate) => candidate.isSupportedPage(url));
  if (!adapter) throw new Error("請開啟支援的商品頁，或在側欄貼上優惠條款。");
  return adapter.extractPromotionSnapshot(document, url, includeOffers);
}

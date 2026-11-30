import type { AuditSnapshot } from "../shared/promotionAudit";
import type { TaiwanRetailer } from "../shared/structuredOffers";
import { extractShopeeProductPreview, isShopeeOrigin, isShopeeProductPage } from "./shopeeProductAdapter";
import { extractMomoProductPreview, isMomoOrigin, isMomoProductPage } from "./momoProductAdapter";
import { extractPchomeProductPreview, isPchomeOrigin, isPchomeProductPage } from "./pchomeProductAdapter";
import { parseTaiwanProductUrl } from "./taiwanProductReader";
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

export function isTaiwanRetailOrigin(pageUrl: string): boolean {
  const url = parseTaiwanProductUrl(pageUrl);
  return url !== null && (isShopeeOrigin(url) || isMomoOrigin(url) || isPchomeOrigin(url));
}

export function taiwanProductRetailer(url: string): TaiwanRetailer | undefined {
  if (isShopeeProductPage(url)) return "shopee";
  if (isMomoProductPage(url)) return "momo";
  if (isPchomeProductPage(url)) return "pchome";
  return undefined;
}

export function readPromotionPage(document: Document, url: string, includeOffers = true): AuditSnapshot {
  const adapter = adapters.find((candidate) => candidate.isSupportedPage(url));
  if (!adapter) throw new Error("請開啟 Temu、蝦皮、momo 或 PChome 24h 商品頁，或在側欄貼上優惠條款。");
  return adapter.extractPromotionSnapshot(document, url, includeOffers);
}

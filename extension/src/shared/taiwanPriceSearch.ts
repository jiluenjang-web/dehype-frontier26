import { MAX_RESULTS, parseTwdPrice, summarizePrices, type ComparableProduct } from "./priceComparison";
import type { PriceComparisonResult } from "./productInfo";
import { isTaiwanRetailer, type TaiwanRetailer } from "./structuredOffers";

export const TAIWAN_PRICE_SEARCH_PLAN = "DEHYPE_TAIWAN_PRICE_SEARCH_PLAN";
export const TAIWAN_PRICE_SEARCH_READ = "DEHYPE_TAIWAN_PRICE_SEARCH_READ";

const sites = {
  shopee: { origin: "https://shopee.tw", hosts: ["shopee.tw", "www.shopee.tw"] },
  momo: { origin: "https://www.momoshop.com.tw", hosts: ["www.momoshop.com.tw", "m.momoshop.com.tw"] },
  pchome: { origin: "https://24h.pchome.com.tw", hosts: ["24h.pchome.com.tw"] },
};

export interface TaiwanPriceSearchPlan {
  type: typeof TAIWAN_PRICE_SEARCH_PLAN;
  retailer: TaiwanRetailer;
  productId: string;
  productName: string;
  searchKeyword: string;
  fallbackKeyword?: string;
}

export type TaiwanPriceSearchReadRequest = { type: typeof TAIWAN_PRICE_SEARCH_READ; retailer: TaiwanRetailer; keyword: string };
export type TaiwanPriceSearchReadResponse = { type: typeof TAIWAN_PRICE_SEARCH_READ; products: ComparableProduct[] };

export function taiwanSearchUrl(retailer: TaiwanRetailer, keyword: string): string {
  const { origin } = sites[retailer];
  if (retailer === "shopee") {
    const url = new URL("/search", origin);
    url.searchParams.set("keyword", keyword);
    return url.href;
  }
  return new URL(`/search/${encodeURIComponent(keyword)}`, origin).href;
}

export function readTaiwanSearchLocation(rawUrl: string): { retailer: TaiwanRetailer; keyword: string } | undefined {
  const url = parseHttps(rawUrl);
  if (!url) return undefined;
  if (sites.shopee.hosts.includes(url.hostname) && url.pathname === "/search") {
    const keyword = url.searchParams.get("keyword")?.trim();
    return validKeyword(keyword) ? { retailer: "shopee", keyword } : undefined;
  }
  const retailer = url.origin === sites.momo.origin ? "momo" : url.origin === sites.pchome.origin ? "pchome" : undefined;
  const path = /^\/search\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  if (!retailer || !path) return undefined;
  try {
    const keyword = decodeURIComponent(path).trim();
    return validKeyword(keyword) ? { retailer, keyword } : undefined;
  } catch {
    return undefined;
  }
}

export function taiwanSearchProductLink(retailer: TaiwanRetailer, rawUrl: string): { productId: string; productUrl: string } | undefined {
  const url = parseHttps(rawUrl);
  const { hosts, origin } = sites[retailer];
  if (!url || !hosts.includes(url.hostname)) return undefined;
  if (retailer === "shopee") {
    const match = /^\/product\/(\d+)\/(\d+)\/?$|^\/[^/]+-i\.(\d+)\.(\d+)\/?$/.exec(url.pathname);
    const shop = match?.[1] ?? match?.[3];
    const item = match?.[2] ?? match?.[4];
    return shop && item ? { productId: `${shop}.${item}`, productUrl: `${origin}/product/${shop}/${item}` } : undefined;
  }
  if (retailer === "pchome") {
    const id = /^\/prod\/([a-z0-9]+-[a-z0-9]+)\/?$/i.exec(url.pathname)?.[1]?.toUpperCase();
    return id ? { productId: id, productUrl: `${origin}/prod/${id}` } : undefined;
  }
  const id = /^\/product\/(\d+)\/?$/.exec(url.pathname)?.[1] ??
    (/^\/(?:goods\/GoodsDetail\.jsp|goods\.momo)$/i.test(url.pathname) ? url.searchParams.get("i_code") : null);
  if (id && /^\d+$/.test(id)) return { productId: id, productUrl: `${origin}/goods/GoodsDetail.jsp?i_code=${id}` };
  const partner = /^\/TP\/(TP\d+)\/goodsDetail\/(TP\d+)\/?$/i.exec(url.pathname);
  return partner?.[1] && partner[2] ? { productId: partner[2], productUrl: `${origin}/TP/${partner[1]}/goodsDetail/${partner[2]}` } : undefined;
}

export function taiwanProductIdentity(url: string): { retailer: TaiwanRetailer; productId: string; productUrl: string } | undefined {
  for (const retailer of ["shopee", "momo", "pchome"] as const) {
    const link = taiwanSearchProductLink(retailer, url);
    if (link) return { retailer, ...link };
  }
  return undefined;
}

export function taiwanSearchRetailerForOrigin(rawUrl: string): TaiwanRetailer | undefined {
  const url = parseHttps(rawUrl);
  return url && (["shopee", "momo", "pchome"] as const).find((retailer) => sites[retailer].hosts.includes(url.hostname));
}

export function taiwanSearchKeyword(title: string): string {
  return title.normalize("NFKC")
    .replace(/\[[^\]]*(?:限時|優惠|熱銷|折扣|免運|現貨|新品|推薦|最低價)[^\]]*\]|【[^】]*(?:限時|優惠|熱銷|折扣|免運|現貨|新品|推薦|最低價)[^】]*】/g, " ")
    .replace(/(?:限時搶購|熱銷推薦|熱賣推薦|全台最低價|免運優惠|限量現貨|買\s*\d+\s*送\s*\d+)/g, " ")
    .replace(/[^\p{L}\p{N}\s+.-]/gu, " ").trim().split(/\s+/).slice(0, 6).join(" ")
    .slice(0, 48).trim();
}

export function taiwanSearchFallbackKeyword(title: string, searchKeyword: string): string | undefined {
  // Keep common compound product types together even when the title includes a model number.
  const category = /保溫(?:保冷)?([杯瓶壺])/u.exec(title)?.[1];
  if (category) {
    const keyword = `保溫${category}`;
    return keyword !== searchKeyword ? keyword : undefined;
  }
  const phrase = searchKeyword.match(/\p{Script=Han}{2,}/gu)?.at(-1);
  const segments = phrase ? [...new Intl.Segmenter("zh-TW", { granularity: "word" }).segment(phrase)] : [];
  const last = segments.at(-1)?.segment;
  const shorter = last ? (last.length > 1 ? last : segments.slice(-2).map(({ segment }) => segment).join(""))
    : searchKeyword.split(/\s+/).slice(0, 2).join(" ");
  return shorter.length >= 2 && shorter !== searchKeyword ? shorter : undefined;
}

export function isTaiwanPriceSearchPlan(value: unknown): value is TaiwanPriceSearchPlan {
  return record(value) && value.type === TAIWAN_PRICE_SEARCH_PLAN && isTaiwanRetailer(value.retailer) &&
    typeof value.productId === "string" && Boolean(value.productId) && typeof value.productName === "string" &&
    Boolean(value.productName.trim()) && validKeyword(value.searchKeyword) &&
    (value.fallbackKeyword === undefined || validKeyword(value.fallbackKeyword));
}

export function isTaiwanPriceSearchReadRequest(value: unknown): value is TaiwanPriceSearchReadRequest {
  return record(value) && value.type === TAIWAN_PRICE_SEARCH_READ && isTaiwanRetailer(value.retailer) && validKeyword(value.keyword);
}

export function summarizeTaiwanPriceSearch(
  retailer: TaiwanRetailer, searchKeyword: string, productName: string, input: unknown, excludedId?: string,
): PriceComparisonResult | undefined {
  if (!Array.isArray(input)) return undefined;
  const products = new Map<string, ComparableProduct>();
  for (const candidate of input) {
    if (products.size >= MAX_RESULTS) break;
    if (!record(candidate) || typeof candidate.name !== "string" || !candidate.name.trim() ||
      typeof candidate.productUrl !== "string" || typeof candidate.priceStr !== "string") continue;
    const link = taiwanSearchProductLink(retailer, candidate.productUrl);
    const price = parseTwdPrice(candidate.priceStr, retailer === "momo");
    if (!link || !price || price.price <= 0 || link.productId === excludedId || products.has(link.productId)) continue;
    products.set(link.productId, { ...link, ...price, name: candidate.name.trim().slice(0, 240) });
  }
  const list = [...products.values()];
  const summary = summarizePrices(list.map(({ price }) => price));
  return summary && { ...summary, type: "DEHYPE_PRICE_COMPARISON_RESULT", source: "dom", retailer, searchKeyword, productName, products: list };
}

function parseHttps(rawUrl: string): URL | undefined {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:" && !url.port && !url.username && !url.password ? url : undefined;
  } catch {
    return undefined;
  }
}

function validKeyword(value: unknown): value is string {
  return typeof value === "string" && /[\p{L}\p{N}]/u.test(value) && value.length <= 120;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

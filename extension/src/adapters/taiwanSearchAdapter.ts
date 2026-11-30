import { parseMarketplacePrice, parseTwdPrice, type ComparableProduct } from "../shared/priceComparison";
import { taiwanSearchProductLink } from "../shared/taiwanPriceSearch";
import { isUsRetailer, type Retailer } from "../shared/retailers";
import { visibleProductText } from "./taiwanProductReader";

const cards: Record<Retailer, string> = {
  shopee: '.shopee-search-item-result__item, [data-sqe="item"], [data-testid="product-card"]',
  momo: 'li.listAreaLi, [data-testid="product-card"]',
  pchome: 'a.c-prodInfoV2__link, a:has([data-regression="prod_name"])',
  amazon: '[data-component-type="s-search-result"][data-asin]',
  ebay: 'li.s-item, li.s-card',
};
const titles: Record<Retailer, string> = {
  shopee: '[data-testid="product-name"], [data-sqe="name"], h2, h3, [class*="line-clamp-2"]',
  momo: 'h3.prdName, [data-testid="product-name"]',
  pchome: '[data-regression="prod_name"]',
  amazon: 'h2',
  ebay: '.s-card__title, .s-item__title',
};
const currentPrices: Record<Retailer, string> = {
  shopee: '[data-testid="price"], [data-testid="current-price"], [data-sqe="price"]',
  momo: '.price b, [data-testid="current-price"]',
  pchome: '[data-regression="prod_price"]',
  amazon: '.a-price:not(.a-text-price) .a-offscreen',
  ebay: '.s-card__price, .s-item__price',
};

export function readTaiwanSearchProducts(document: Document, retailer: Retailer): ComparableProduct[] {
  const products = new Map<string, ComparableProduct>();
  let results = Array.from(document.querySelectorAll<HTMLElement>(cards[retailer]));
  if (results.length === 0 && retailer === "shopee") {
    const grid = document.querySelector('.shopee-search-item-result__items, [data-testid="search-results"], main');
    results = Array.from(grid?.querySelectorAll<HTMLAnchorElement>('a[href*="-i."], a[href*="/product/"]') ?? []);
  }
  for (const card of results) {
    if (products.size >= (isUsRetailer(retailer) ? 100 : 60)) break;
    if (card.querySelector('.sponsor-tag, [data-testid="ad-badge"]')) continue;
    if (retailer === "amazon" && card.querySelector('[data-component-type="sp-sponsored-result"], .puis-sponsored-label-text, .s-sponsored-label-info-icon')) continue;
    if (retailer === "ebay" && (card.querySelector('.s-item__bids, .s-card__bidCount') ||
      [...card.querySelectorAll('.s-item__purchase-options, .s-card__attribute-row, .s-card__attribute')].some((element) => /\b(?:\d+\s+bids?|auction|current bid)\b/i.test(visibleProductText(element))))) continue;
    const anchors = card instanceof HTMLAnchorElement ? [card] : [...card.querySelectorAll<HTMLAnchorElement>('a[href]')];
    const link = retailer === "amazon" ? taiwanSearchProductLink(retailer, `https://www.amazon.com/dp/${card.getAttribute("data-asin")}`)
      : anchors.map((anchor) => taiwanSearchProductLink(retailer, anchor.href)).find(Boolean);
    if (!link || products.has(link.productId)) continue;
    const heading = [...card.querySelectorAll(titles[retailer])].map(visibleProductText).find((value) => /\p{L}/u.test(value));
    const image = card.querySelector('img[alt]');
    const name = heading?.replace(/\s*Opens in a new window or tab\s*$/i, "").trim() ??
      (retailer === "shopee" && image && visibleProductText(card) ? image.getAttribute("alt")?.trim() : undefined);
    if (!name || !/\p{L}/u.test(name) || /^(?:商品圖片|商品圖|product image|shop on ebay)$/i.test(name)) continue;
    const marked = [...card.querySelectorAll(currentPrices[retailer])];
    const prices = marked.length > 0 || retailer !== "shopee" ? marked : [...card.querySelectorAll("span,div")];
    const validPrices = new Map<string, NonNullable<ReturnType<typeof parseTwdPrice>>>();
    for (const element of prices) {
      if (!isListedPrice(element, card)) continue;
      const text = visibleProductText(element);
      const price = isUsRetailer(retailer) ? parseMarketplacePrice(text) : parseTwdPrice(text, retailer === "momo");
      if (price && price.price > 0) validPrices.set(isUsRetailer(retailer) ? price.priceStr : String(price.price), price);
    }
    // Price ranges and ambiguous multiple prices cannot represent one comparable listing.
    if (validPrices.size !== 1) continue;
    const price = validPrices.values().next().value;
    if (price) products.set(link.productId, { ...link, ...price, name: name.slice(0, 240) });
  }
  return [...products.values()];
}

const conditionalPrice = /券後|折價券|折抵|滿額|點數|運費|每件|起價|\d\s*(?:起|[~～至–—-])\s*\$?\s*\d*|\d\s*起\s*$/i;

function isListedPrice(element: Element, card: Element): boolean {
  if (element.querySelector('del, s, strike, [class*="line-through"]')) return false;
  const view = element.ownerDocument.defaultView;
  for (let parent: Element | null = element; parent && parent !== card; parent = parent.parentElement) {
    if (parent.matches('del, s, strike, .a-text-price, [class*="line-through"], [data-testid="original-price"], [data-testid="voucher"]') ||
      view?.getComputedStyle(parent).textDecorationLine?.includes("line-through")) return false;
  }
  const parent = element.parentElement;
  const context = parent && parent !== card ? parent.textContent?.normalize("NFKC").replace(/\s+/g, " ").trim() : "";
  return !context || context.length > 64 || !conditionalPrice.test(context);
}

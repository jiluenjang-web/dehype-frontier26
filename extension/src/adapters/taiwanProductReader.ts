import { cleanAuditText, type AuditSnapshot } from "../shared/promotionAudit";
import { MAX_STRUCTURED_OFFERS, taiwanRetailers, type StructuredOffer, type TaiwanRetailer } from "../shared/structuredOffers";
import { parseTaiwanOffer } from "./taiwanOfferWording";

const commonOfferSelectors = [
  '[data-testid="voucher-card"]', '[data-testid="product-voucher"]',
  '[data-testid="product-offer"]', '[data-testid="product-shipping-promotion"]',
];
const excluded = '[hidden], [aria-hidden="true"], nav, aside, [role="dialog"], [data-testid*="recommend" i]';

export interface TaiwanProductLayout {
  summary: string;
  headings: string;
  selectedVariants: string;
  prices: string;
  barePriceInTwd?: boolean;
  offerCards: string[];
  offerHeading?: (element: Element) => Element | null | undefined;
  readSummaryLines?: boolean;
}

export function parseTaiwanProductUrl(pageUrl: string): URL | null {
  try {
    const url = new URL(pageUrl);
    return url.protocol === "https:" && !url.port ? url : null;
  } catch {
    return null;
  }
}

export function visibleProductText(element: Element): string {
  return readVisibleProductText(element, "form");
}

export function visibleProductTextWithAmazonBuyBox(element: Element): string {
  return readVisibleProductText(element, "form:not(#addToCart)");
}

function readVisibleProductText(element: Element, excludedForms: string): string {
  if (element.closest(excluded) || element.closest(excludedForms)) return "";
  const view = element.ownerDocument.defaultView;
  if (view?.getComputedStyle(element).visibility === "hidden") return "";
  for (let parent: Element | null = element; view && parent; parent = parent.parentElement) {
    if (view.getComputedStyle(parent).display === "none") return "";
  }
  return cleanAuditText(element.textContent ?? "");
}

function readOfferEvidence(element: Element): string {
  if (!visibleProductText(element)) return "";
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    const text = node.textContent?.trim();
    if (!parent || !text || parent.closest("script, style, template") || !visibleProductText(parent)) continue;
    parts.push(text);
    if (parts.join(" ").length > 220) return "";
  }
  return cleanAuditText(parts.join(" "));
}

function readOffers(root: Element, summary: Element | null, platform: TaiwanRetailer, layout: TaiwanProductLayout): StructuredOffer[] {
  const offerSelector = [...layout.offerCards, ...commonOfferSelectors].join(", ");
  const offers: StructuredOffer[] = [];
  const seen = new Set<string>();
  const cards = Array.from(root.querySelectorAll(offerSelector))
    .filter((card) => !card.querySelector(offerSelector));
  const lines = Array.from((layout.readSummaryLines ? summary?.querySelectorAll("p, li, button") : undefined) ?? [])
    .filter((line) => !line.closest(offerSelector) && !line.querySelector(offerSelector));
  for (const element of [...cards, ...lines].slice(0, 200)) {
    const wording = readOfferEvidence(element);
    if (!wording) continue;
    const heading = layout.offerHeading?.(element);
    const caption = heading ? visibleProductText(heading) : "";
    const evidence = caption ? `${caption} ${wording}` : wording;
    if (evidence.length > 220 || seen.has(evidence)) continue;
    const offer = parseTaiwanOffer(evidence, platform);
    if (!offer) continue;
    seen.add(evidence);
    offers.push(offer);
    if (offers.length === MAX_STRUCTURED_OFFERS) break;
  }
  return offers;
}

export function readTaiwanProduct(document: Document, platform: TaiwanRetailer, layout: TaiwanProductLayout, includeOffers = true): AuditSnapshot {
  const summary = document.querySelector(layout.summary);
  const main = document.querySelector("main");
  const root = summary ?? main;
  const headings = new Set(Array.from(root?.querySelectorAll(layout.headings) ?? [], visibleProductText).filter(Boolean));
  const product = headings.size === 1 ? [...headings][0] : undefined;
  if (!product || /^(?:蝦皮購物|Shopee|momo購物網|PChome\s*24h購物|登入|驗證|安全驗證|請完成驗證|Login|Access Denied)$/i.test(product)) {
    throw new Error(`${taiwanRetailers[platform]} 商品資料尚未讀取。請確認商品頁已載入，或在側欄貼上活動條款。`);
  }

  // Read only explicit selections and labelled prices in the product summary.
  const selected = Array.from(summary?.querySelectorAll(layout.selectedVariants) ?? [], visibleProductText).filter(Boolean);
  const prices = new Set(Array.from(summary?.querySelectorAll(layout.prices) ?? [], visibleProductText)
    .map((price) => price.normalize("NFKC"))
    .map((price) => layout.barePriceInTwd && /^\d+(?:,\d{3})*$/.test(price) ? `${price} 元` : price)
    .filter((price) => /^(?:(?:NT\s*)?\$\s*\d+(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:,\d{3})*\s*元)$/.test(price)));
  const price = prices.size === 1 ? [...prices][0] : undefined;
  const offers = includeOffers && root ? readOffers(platform === "shopee" && main?.contains(root) ? main : root, summary, platform, layout) : [];

  return {
    product,
    ...(selected.length && { variant: [...new Set(selected)].join(" · ") }),
    lines: [],
    preview: { platform, ...(price && { price }), ...(offers.length && { offers }) },
  };
}

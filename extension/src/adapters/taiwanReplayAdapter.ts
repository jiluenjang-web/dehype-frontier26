import { readPromotionPage, productPageRetailer } from "./promotionPageAdapters";
import { findTaiwanNeutralRoot, findTaiwanNeutralizationTargets } from "./taiwanNeutralization";
import { shopeeProductSummary } from "./shopeeProductAdapter";
import { visibleProductText } from "./taiwanProductReader";
import { readTaiwanSearchLocation } from "../shared/taiwanPriceSearch";
import { parseTwdPrice } from "../shared/priceComparison";
import { isUsRetailer, type Retailer } from "../shared/retailers";

export function createTaiwanReplayAdapter(retailer: Retailer) {
  const isSupportedPage = (url: string): boolean => productPageRetailer(url) === retailer;
  return {
    isSupportedPage,
    isLinkSourcePage: (url: string) => isSupportedPage(url) || readTaiwanSearchLocation(url)?.retailer === retailer,
    findInteractionRoot: (document: Document) => findTaiwanNeutralRoot(document, retailer),
    extractProductInfo(document: Document, url: string) {
      const snapshot = readPromotionPage(document, url, false);
      const twdPrice = snapshot.preview?.price && parseTwdPrice(snapshot.preview.price);
      if (retailer === "shopee" && !twdPrice && !snapshot.variant && !document.querySelector(shopeeProductSummary)) {
        throw new Error("Open the fully loaded Shopee product to record it.");
      }
      const price = isUsRetailer(retailer) ? snapshot.currentPrice : twdPrice ? `NT$${twdPrice.price}` : undefined;
      return {
        name: { id: "replay-name", value: snapshot.product },
        ...(price && { currentPrice: { id: "replay-price", value: price } }),
        ...(snapshot.variant && { selectedVariant: snapshot.variant.slice(0, 160) }),
      };
    },
    findNeutralizationTargets(document: Document) {
      const surface = findTaiwanNeutralRoot(document, retailer);
      return surface ? findTaiwanNeutralizationTargets(surface, retailer)
        .filter(({ element }) => element.hasAttribute("data-dehype-suppressed") || visibleProductText(element))
        .slice(0, 12) : [];
    },
  };
}

import { readPromotionPage, taiwanProductRetailer } from "./promotionPageAdapters";
import { findTaiwanNeutralRoot, findTaiwanNeutralizationTargets } from "./taiwanNeutralization";
import { visibleProductText } from "./taiwanProductReader";
import { readTaiwanSearchLocation } from "../shared/taiwanPriceSearch";
import { parseTwdPrice } from "../shared/priceComparison";
import type { TaiwanRetailer } from "../shared/structuredOffers";

export function createTaiwanReplayAdapter(retailer: TaiwanRetailer) {
  const isSupportedPage = (url: string): boolean => taiwanProductRetailer(url) === retailer;
  return {
    isSupportedPage,
    isLinkSourcePage: (url: string) => isSupportedPage(url) || readTaiwanSearchLocation(url)?.retailer === retailer,
    findInteractionRoot: (document: Document) => findTaiwanNeutralRoot(document, retailer),
    extractProductInfo(document: Document, url: string) {
      const snapshot = readPromotionPage(document, url, false);
      const price = snapshot.preview?.price && parseTwdPrice(snapshot.preview.price);
      return {
        name: { id: "replay-name", value: snapshot.product },
        ...(price && { currentPrice: { id: "replay-price", value: `NT$${price.price}` } }),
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

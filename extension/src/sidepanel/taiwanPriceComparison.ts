import type { PriceComparisonResult } from "../shared/productInfo";
import { summarizeTaiwanPriceSearch, taiwanSearchUrl, TAIWAN_PRICE_SEARCH_READ, type TaiwanPriceSearchPlan } from "../shared/taiwanPriceSearch";

type SearchTabs = Pick<typeof chrome.tabs, "create" | "sendMessage" | "remove">;

export async function compareTaiwanPrices(
  tabs: SearchTabs, plan: TaiwanPriceSearchPlan, signal: AbortSignal,
): Promise<PriceComparisonResult | undefined> {
  signal.throwIfAborted();
  const url = taiwanSearchUrl(plan.retailer, plan.searchKeyword);
  const { id } = await tabs.create({ active: false, url });
  if (typeof id !== "number") throw new Error("無法開啟背景搜尋分頁。");
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => closing ??= tabs.remove(id).catch(() => {
    // The search tab may already have been closed.
  });
  signal.addEventListener("abort", close, { once: true });
  let lastResult: PriceComparisonResult | undefined;
  let lastSignature: string | undefined;
  const deadline = Date.now() + 10_000;
  try {
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      const response: unknown = await tabs.sendMessage(id, {
        type: TAIWAN_PRICE_SEARCH_READ, retailer: plan.retailer, keyword: plan.searchKeyword,
      }, { frameId: 0 }).catch(() => undefined);
      signal.throwIfAborted();
      if (typeof response === "object" && response !== null && "type" in response &&
        response.type === TAIWAN_PRICE_SEARCH_READ && "products" in response) {
        lastResult = summarizeTaiwanPriceSearch(plan.retailer, plan.searchKeyword, plan.productName, response.products, plan.productId);
        const signature = JSON.stringify(lastResult?.products);
        if (lastResult && signature === lastSignature) return lastResult;
        lastSignature = signature;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 450));
    }
    return lastResult;
  } finally {
    signal.removeEventListener("abort", close);
    await close();
  }
}

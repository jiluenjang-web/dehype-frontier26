import type { PriceComparisonResult } from "../shared/productInfo";
import { summarizeTaiwanPriceSearch, taiwanSearchUrl, TAIWAN_PRICE_SEARCH_READ, type TaiwanPriceSearchPlan } from "../shared/taiwanPriceSearch";

type SearchTabs = Pick<typeof chrome.tabs, "create" | "sendMessage" | "remove">;
const MIN_COMPARABLE_LISTINGS = 3;

export async function compareTaiwanPrices(
  tabs: SearchTabs, plan: TaiwanPriceSearchPlan, signal: AbortSignal,
): Promise<PriceComparisonResult | undefined> {
  const fallback = plan.fallbackKeyword === plan.searchKeyword ? undefined : plan.fallbackKeyword;
  const exact = await readSearchTab(tabs, plan, plan.searchKeyword, signal, fallback ? 6_000 : 10_000);
  if (exact === undefined || !fallback || (exact?.products.length ?? 0) >= MIN_COMPARABLE_LISTINGS) return exact ?? undefined;
  const broader = await readSearchTab(tabs, plan, fallback, signal, 10_000);
  return (broader?.products.length ?? 0) > (exact?.products.length ?? 0) ? broader ?? undefined : exact ?? undefined;
}

async function readSearchTab(
  tabs: SearchTabs, plan: TaiwanPriceSearchPlan, keyword: string, signal: AbortSignal, timeoutMs: number,
): Promise<PriceComparisonResult | null | undefined> {
  signal.throwIfAborted();
  const url = taiwanSearchUrl(plan.retailer, keyword);
  const { id } = await tabs.create({ active: false, url });
  if (typeof id !== "number") throw new Error("無法開啟背景搜尋分頁。");
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => closing ??= tabs.remove(id).catch(() => {
    // The search tab may already have been closed.
  });
  signal.addEventListener("abort", close, { once: true });
  let lastResult: PriceComparisonResult | null | undefined;
  let lastSignature: string | undefined;
  const deadline = Date.now() + timeoutMs;
  try {
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      const response: unknown = await tabs.sendMessage(id, {
        type: TAIWAN_PRICE_SEARCH_READ, retailer: plan.retailer, keyword,
      }, { frameId: 0 }).catch(() => undefined);
      signal.throwIfAborted();
      if (typeof response === "object" && response !== null && "type" in response &&
        response.type === TAIWAN_PRICE_SEARCH_READ && "products" in response) {
        lastResult = summarizeTaiwanPriceSearch(plan.retailer, keyword, plan.productName, response.products, plan.productId, plan.currency) ?? null;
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

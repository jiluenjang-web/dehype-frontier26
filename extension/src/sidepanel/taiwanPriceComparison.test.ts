import { expect, it, vi } from "vitest";
import { compareTaiwanPrices } from "./taiwanPriceComparison";
import { TAIWAN_PRICE_SEARCH_PLAN, TAIWAN_PRICE_SEARCH_READ } from "../shared/taiwanPriceSearch";

it("uses a temporary PChome window when background tabs return no usable listings", async () => {
  vi.useFakeTimers();
  try {
    const tabs = {
      create: vi.fn().mockResolvedValueOnce({ id: 11 }).mockResolvedValueOnce({ id: 12 }),
      sendMessage: vi.fn(async (tabId: number) => tabId === 13 ? {
        type: TAIWAN_PRICE_SEARCH_READ,
        products: [
          { name: "原商品", priceStr: "$1935", productUrl: "https://24h.pchome.com.tw/prod/DEBWN3-A900JXKJ3" },
          { name: "另一個保溫瓶", priceStr: "$399", productUrl: "https://24h.pchome.com.tw/prod/DEBWN3-A900JXKJ4" },
        ],
      } : undefined),
      remove: vi.fn().mockResolvedValue(undefined),
    };
    const windows = {
      create: vi.fn().mockResolvedValue({ id: 2 }),
      get: vi.fn().mockResolvedValue({ id: 2, tabs: [{ id: 13 }] }),
      remove: vi.fn().mockResolvedValue(undefined),
    };
    const result = compareTaiwanPrices(tabs, {
      type: TAIWAN_PRICE_SEARCH_PLAN, retailer: "pchome", productId: "DEBWN3-A900JXKJ3",
      productName: "原商品", searchKeyword: "真空保溫瓶500ml", fallbackKeyword: "保溫瓶",
    }, new AbortController().signal, windows);
    await vi.runAllTimersAsync();
    expect((await result)?.products.map(({ name }) => name)).toEqual(["另一個保溫瓶"]);
    expect(windows.create).toHaveBeenCalledWith({ focused: false, type: "popup",
      url: "https://24h.pchome.com.tw/search/%E4%BF%9D%E6%BA%AB%E7%93%B6" });
    expect(windows.remove).toHaveBeenCalledExactlyOnceWith(2);
    expect(tabs.remove.mock.calls).toEqual([[11], [12]]);
  } finally {
    vi.useRealTimers();
  }
});

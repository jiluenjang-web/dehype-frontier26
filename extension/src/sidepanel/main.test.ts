import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GetPageStateResponse } from "../shared/productInfo";

const sidepanelHtml = readFileSync(
  resolve(process.cwd(), "extension/src/sidepanel/index.html"),
  "utf8",
);

describe("Dehype side panel", () => {
  const storedValues: Record<string, unknown> = {};
  let storageChangeListener: (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => void;
  let messageListener: (message: unknown, sender?: { tab: { id: number } }) => void = () => {};
  let pageState: GetPageStateResponse = {
    type: "DEHYPE_PAGE_STATE_RESULT",
    neutralized: false,
    priceComparisonActive: false,
    supportedProduct: true,
  };
  const tabsSendMessage = vi.fn(async (_tabId: number, message: { type?: string }): Promise<unknown> =>
    message.type === "DEHYPE_GET_PAGE_STATE" ? pageState : undefined,
  );
  const tabsCreate = vi.fn(async () => ({ id: 84 }));
  const tabsRemove = vi.fn(async () => undefined);
  const storage = {
    get: vi.fn(async () => storedValues),
    set: vi.fn(async (values: Record<string, unknown>) => Object.assign(storedValues, values)),
    remove: vi.fn(async (key: string) => delete storedValues[key]),
  };

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    tabsSendMessage.mockReset().mockImplementation(async (_tabId, message) =>
      message.type === "DEHYPE_GET_PAGE_STATE" ? pageState : undefined);
    for (const key of Object.keys(storedValues)) delete storedValues[key];
    pageState = {
      type: "DEHYPE_PAGE_STATE_RESULT",
      neutralized: false,
      priceComparisonActive: false,
      supportedProduct: true,
    };
    window.location.hash = "";
    document.body.innerHTML = sidepanelHtml.match(/<body>([\s\S]*)<\/body>/)?.[1] ?? "";
    vi.stubGlobal("chrome", {
      storage: {
        local: storage,
        onChanged: { addListener: vi.fn((listener) => { storageChangeListener = listener; }) },
      },
      runtime: {
        onMessage: { addListener: vi.fn((listener) => { messageListener = listener; }) },
      },
      tabs: {
        query: vi.fn(async () => [{
          id: 42,
          active: true,
          url: "https://www.temu.com/product-g-123.html",
        }]),
        sendMessage: tabsSendMessage,
        create: tabsCreate,
        remove: tabsRemove,
      },
      scripting: { executeScript: vi.fn() },
      permissions: { request: vi.fn(async () => true), remove: vi.fn(async () => true) },
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("opens on a focused home with Neutralize as the primary action", async () => {
    await import("./main.js");
    await vi.waitFor(() => expect(element("#status").textContent).toBe("Dehype is ready."));
    expect(element("#home-view").hidden).toBe(false);
    expect(element("#needs-view").hidden).toBe(true);
    expect(button("#neutralize-button").textContent).toBe("Neutralize this page");
    expect(button("#neutralize-button").hidden).toBe(false);
    expect(button("#ai-setup-notice").hidden).toBe(false);
    expect(document.querySelectorAll(".feature-link")).toHaveLength(4);
    expect(button('[data-view-target="audit"]').textContent).toContain("Promotion check");
  });

  it("restores the Neutralize button state from the active product page", async () => {
    pageState.neutralized = true;
    pageState.neutralizationReport = { total: 1, changes: [
      { action: "rewritten", reason: "scarcity", before: "Only 3 left!", after: "3 available" },
    ] };
    await import("./main.js");
    await vi.waitFor(() =>
      expect(button("#neutralize-button").textContent).toBe("Restore original page"),
    );
    expect(element("#neutralize-state").textContent).toBe("Neutralized ✓");
    expect(element("#neutralization-comparison").hidden).toBe(false);
    expect(element("#neutralization-changes").textContent).toContain("Only 3 left!");
    expect(element("#neutralization-changes").textContent).toContain("3 available");

    pageState.neutralizationReport = { total: 0, changes: [] };
    messageListener({ type: "DEHYPE_NEUTRALIZATION_UPDATED" }, { tab: { id: 81 } });
    expect(element("#neutralization-changes").textContent).toContain("Only 3 left!");
    messageListener({ type: "DEHYPE_NEUTRALIZATION_UPDATED" }, { tab: { id: 42 } });
    await vi.waitFor(() => expect(element("#neutralization-changes").children).toHaveLength(0));
  });

  it("runs local retailer neutralization and restore without saving provider settings", async () => {
    pageState.localNeutralization = true;
    await import("./main.js");
    await vi.waitFor(() => expect(button("#neutralize-button").hidden).toBe(false));
    expect(button("#compare-prices-button").disabled).toBe(false);
    expect(input("#neutralize-ai").checked).toBe(false);
    tabsSendMessage.mockResolvedValueOnce({
      type: "DEHYPE_REBUILD_CURRENT_PRODUCT_RESULT",
      productInfo: { name: { id: "preserved", value: "保溫杯" } },
      source: "structural", appliedFields: [], suppressedElementCount: 2, deemphasizedElementCount: 0,
      neutralizationReport: { total: 2, changes: [
        { action: "hidden", reason: "countdown", before: "<img src=x> Sale ends in 30 seconds", after: "" },
        { action: "softened", reason: "promotion", before: "Buy now", after: "Buy now" },
      ] },
    });
    button("#neutralize-button").click();
    await vi.waitFor(() => expect(button("#neutralize-button").textContent).toBe("Restore original page"));
    expect(tabsSendMessage.mock.lastCall?.[1]).toEqual({ type: "DEHYPE_REBUILD_CURRENT_PRODUCT" });
    expect(storage.set).not.toHaveBeenCalled();
    expect(element("#neutralization-comparison-status").textContent).toBe("2 changes on this page.");
    expect(element("#neutralization-changes").textContent).toContain("<img src=x> Sale ends in 30 seconds");
    expect(document.querySelector("#neutralization-changes img")).toBeNull();
    expect(element("#neutralization-changes").textContent).toContain("Hidden from view");
    tabsSendMessage.mockResolvedValueOnce({ type: "DEHYPE_RESTORE_CURRENT_PRODUCT_RESULT" });
    button("#neutralize-button").click();
    await vi.waitFor(() => expect(button("#neutralize-button").textContent).toBe("Neutralize this page"));
    expect(element("#neutralization-comparison").hidden).toBe(true);
    expect(element("#neutralization-changes").children).toHaveLength(0);
    expect(button("#compare-prices-button").disabled).toBe(false);
  });

  it("sends a one-time AI opt-in for the retailer's current product", async () => {
    pageState.localNeutralization = true;
    await import("./main.js");
    await vi.waitFor(() => expect(element("#neutralize-ai-option").hidden).toBe(false));
    input("#neutralize-ai").checked = true;
    tabsSendMessage.mockResolvedValueOnce({
      type: "DEHYPE_REBUILD_CURRENT_PRODUCT_RESULT",
      productInfo: { name: { id: "title", value: "保溫杯" } },
      source: "model", appliedFields: ["name"], suppressedElementCount: 0, deemphasizedElementCount: 0,
    });
    button("#neutralize-button").click();
    await vi.waitFor(() => expect(element("#status").textContent).toContain("AI rewrote product text"));
    expect(tabsSendMessage.mock.lastCall?.[1]).toEqual({ type: "DEHYPE_REBUILD_CURRENT_PRODUCT", useAiForTaiwanRetail: true });
    expect(input("#neutralize-ai").checked).toBe(false);
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("renders the Taiwan Need Match result for the active tab and shows its evidence", async () => {
    pageState.localNeutralization = true;
    storedValues.userNeed = { minBudget: null, maxBudget: 500, mustHave: [], niceToHave: [], exclude: [] };
    await import("./main.js");
    await vi.waitFor(() => expect(element("#status").textContent).toBe("Dehype is ready."));
    tabsSendMessage.mockResolvedValueOnce({
      type: "DEHYPE_TAIWAN_NEED_MATCH_GET",
      view: { source: "local", result: { productName: "保溫杯", status: "matched", explanation: "符合預算",
        budget: { status: "matched", explanation: "頁面標價 NT$239" }, mustHave: [], niceToHave: [], exclude: [] } },
    });
    messageListener({ type: "DEHYPE_TAIWAN_NEED_MATCH_UPDATED" }, { tab: { id: 81 } });
    messageListener({ type: "DEHYPE_TAIWAN_NEED_MATCH_UPDATED" }, { tab: { id: 42 } });
    await vi.waitFor(() => expect(element("#need-match-product").textContent).toBe("保溫杯"));
    expect(element("#need-match-explanation").textContent).toContain("On-device");
    expect(element("#need-match-details").textContent).toContain("NT$239");
    expect(tabsSendMessage.mock.lastCall).toEqual([42, { type: "DEHYPE_TAIWAN_NEED_MATCH_GET" }]);
  });

  it("navigates between home, User Need, and settings without stacking views", async () => {
    await import("./main.js");
    await vi.waitFor(() => expect(element("#status").textContent).toBe("Dehype is ready."));
    button('[data-view-target="needs"]').click();
    expect(element("#home-view").hidden).toBe(true);
    expect(element("#needs-view").hidden).toBe(false);
    expect(element("#settings-view").hidden).toBe(true);
    button('[data-view-target="home"]').click();
    button('[data-view-target="settings"]').click();
    expect(element("#home-view").hidden).toBe(true);
    expect(element("#needs-view").hidden).toBe(true);
    expect(element("#settings-view").hidden).toBe(false);
  });

  it.each([
    ["https://www.amazon.com/dp/B0DPXYBWPD", "USD 30", "TWD", 1000, "984.00", "990.00"],
    ["https://www.ebay.com/itm/366731036386", "TWD 984", "USD", 31, "30.00", "29.82"],
  ] as const)("fetches anew for each exchange comparison on %s", async (pageUrl, price, budgetCurrency, maxBudget, first, second) => {
    pageState.localNeutralization = true;
    const need = { budgetCurrency, minBudget: null, maxBudget, mustHave: [], niceToHave: [], exclude: [] };
    storedValues.userNeed = need;
    const fxResponse = (rate: number, date: string) => Response.json({
      source: "cbc", rateDate: "2026-11-30", updatedAt: date, twdPerUsd: rate,
    });
    const fetchRate = vi.fn()
      .mockResolvedValueOnce(fxResponse(32.8, "2026-12-01T02:30:00Z"))
      .mockResolvedValueOnce(fxResponse(33, "2026-12-02T02:30:00Z"))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchRate);
    tabsSendMessage.mockImplementation(async (_tabId, message) => message.type === "DEHYPE_GET_PAGE_STATE" ? pageState : {
      type: "DEHYPE_TAIWAN_NEED_MATCH_GET",
      view: { source: "local", exchange: { pageUrl, price }, result: { productName: "Bottle", status: "unknown", explanation: "Different currencies",
        budget: { status: "unknown", explanation: "Different currencies" }, mustHave: [], niceToHave: [], exclude: [] } },
    });

    await import("./main.js");
    await vi.waitFor(() => expect(element("#status").textContent).toBe("Dehype is ready."));
    button('[data-view-target="needs"]').click();
    await vi.waitFor(() => expect(element("#exchange-comparison").hidden).toBe(false));
    expect(fetchRate).not.toHaveBeenCalled();

    button("#exchange-compare").click();
    await vi.waitFor(() => expect(element("#exchange-status").textContent).toContain("2026年12月1日"));
    expect(element('[aria-label="Budget: matched"]').textContent).toContain(first);
    expect(element("#need-match-details").textContent).toContain(price);
    expect(element("#exchange-status").textContent).toContain("央行 2026-11-30 收盤匯率");
    expect(fetchRate).toHaveBeenCalledWith("https://dehype-exchange-rates.jiluen-jang.chatgpt.site/api/usd-twd.json",
      expect.objectContaining({ cache: "no-store", credentials: "omit" }));
    expect(fetchRate.mock.calls[0]?.[1]).not.toHaveProperty("headers");
    expect(chrome.permissions.request).not.toHaveBeenCalled();

    button("#exchange-compare").click();
    await vi.waitFor(() => expect(element("#exchange-status").textContent).toContain("2026年12月2日"));
    expect(element('[aria-label="Budget: matched"]').textContent).toContain(second);

    button("#exchange-compare").click();
    await vi.waitFor(() => expect(element("#exchange-status").textContent).toContain("暫時無法提供匯率"));
    expect(element('[aria-label="Budget: unknown"]').textContent).toContain("Different currencies");
    expect(fetchRate).toHaveBeenCalledTimes(3);
    expect(storedValues.userNeed).toBe(need);
  });

  it("returns home after AI settings are saved", async () => {
    await import("./main.js");
    await vi.waitFor(() => expect(element("#status").textContent).toBe("Dehype is ready."));
    button('[data-view-target="settings"]').click();
    input("#model").value = "gpt-test";
    input("#api-key").value = "test-key";
    input("#remote-consent").checked = true;

    document.querySelector<HTMLFormElement>("#settings-form")?.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );

    await vi.waitFor(() => {
      expect(element("#status").textContent).toBe("AI settings saved in this browser.");
      expect(element("#home-view").hidden).toBe(false);
      expect(element("#settings-view").hidden).toBe(true);
      expect(button("#ai-setup-notice").hidden).toBe(true);
    });
  });

  it("saves, collapses, edits, and resets user needs", async () => {
    await import("./main.js");
    await vi.waitFor(() => expect(element("#status").textContent).toBe("Dehype is ready."));
    document.querySelector<HTMLSelectElement>("#budget-currency")!.value = "TWD";
    input("#min-budget").value = "100";
    input("#max-budget").value = "500";
    textarea("#must-have").value = "USB-C\nQuiet fan";
    form().dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(element("#summary-section").hidden).toBe(false));
    expect(element("#summary-must-have").textContent).toContain("USB-C");
    expect(element("#summary-max-budget").textContent).toBe("NT$500");
    expect(storedValues.userNeed).toMatchObject({ budgetCurrency: "TWD", maxBudget: 500 });
    expect(fieldset().hidden).toBe(true);
    button("#edit-button").click();
    expect(fieldset().hidden).toBe(false);
    button("#reset-button").click();
    await vi.waitFor(() => {
      expect(storage.remove).toHaveBeenCalledWith("userNeed");
      expect(input("#min-budget").value).toBe("");
    });
  });

  it("loads and updates Need Match Analysis", async () => {
    storedValues.userNeed = { minBudget: null, maxBudget: 500, mustHave: ["USB-C"], niceToHave: [], exclude: [] };
    storedValues.needMatchAnalysis = successAnalysis("first");
    await import("./main.js");
    await vi.waitFor(() => expect(element("#need-match-status").textContent).toBe("matched"));
    expect(element("#need-match-details").textContent).toContain("✓USB-C");
    storageChangeListener(
      { needMatchAnalysis: { oldValue: successAnalysis("first"), newValue: { state: "analyzing", analysisId: "second" } } },
      "local",
    );
    expect(element("#need-match-status").textContent).toBe("Analyzing");
  });

  it.each(["USD", "TWD"] as const)("highlights USD prices only for a USD budget, with %s saved", async (budgetCurrency) => {
    storedValues.userNeed = { budgetCurrency, minBudget: 3, maxBudget: 8, mustHave: [], niceToHave: [], exclude: [] };
    await import("./main.js");
    await vi.waitFor(() => expect(element("#status").textContent).toBe("Dehype is ready."));
    button("#compare-prices-button").click();
    expect(element("#prices-view").hidden).toBe(false);
    await vi.waitFor(() => expect(tabsSendMessage).toHaveBeenCalledWith(42, { type: "DEHYPE_PRICE_COMPARISON" }));
    messageListener({
      type: "DEHYPE_PRICE_COMPARISON_RESULT",
      source: "dom",
      productName: "Product",
      searchKeyword: "Product",
      min: 2.5,
      max: 15,
      median: 7,
      products: [
        { price: 2.5, currency: "USD", name: "P1" },
        { price: 4.5, currency: "USD", name: "P2" },
        { price: 7, currency: "USD", name: "P3" },
        { price: 10, currency: "USD", name: "P4" },
        { price: 15, currency: "USD", name: "P5" },
      ],
    });
    expect(element("#prices-view").hidden).toBe(false);
    expect(element("#home-view").hidden).toBe(true);
    expect(element("#price-median").textContent).toBe("7.00 USD");
    expect(element("#price-budget-label").textContent).toBe(budgetCurrency === "USD"
      ? "Budget: 3.00 USD - 8.00 USD" : "Budget in TWD · listings in USD");
    expect(document.querySelector(".price-bar-column.in-budget") !== null).toBe(budgetCurrency === "USD");

    button("#return-to-needs").click();
    expect(element("#home-view").hidden).toBe(false);
    expect(element("#price-chart").children).toHaveLength(0);
    expect(element("#price-median").textContent).toBe("—");
    await vi.waitFor(() => expect(tabsSendMessage).toHaveBeenCalledWith(42, {
      type: "DEHYPE_RETURN_FROM_SEARCH",
    }));
  });

  it("retries sparse Taiwan results with a broader keyword and closes both background tabs", async () => {
    pageState.localNeutralization = true;
    await import("./main.js");
    await vi.waitFor(() => expect(element("#status").textContent).toBe("Dehype is ready."));
    const cards = { type: "DEHYPE_TAIWAN_PRICE_SEARCH_READ", products: [
      { name: "目前商品", priceStr: "$500", productUrl: "https://24h.pchome.com.tw/prod/AA-BB01" },
      { name: "第一款保溫杯", priceStr: "$250", productUrl: "https://24h.pchome.com.tw/prod/AA-BB02" },
      { name: "第二款保溫杯", priceStr: "$550", productUrl: "https://24h.pchome.com.tw/prod/AA-BB03" },
    ] };
    tabsCreate.mockResolvedValueOnce({ id: 83 });
    tabsSendMessage.mockImplementation(async (id, message) => {
      if (id === 84 && message.type === "DEHYPE_TAIWAN_PRICE_SEARCH_READ") return cards;
      if (id === 83 && message.type === "DEHYPE_TAIWAN_PRICE_SEARCH_READ") return { ...cards, products: cards.products.slice(0, 2) };
      if (id === 42 && message.type === "DEHYPE_PRICE_COMPARISON") {
        return { type: "DEHYPE_TAIWAN_PRICE_SEARCH_PLAN", retailer: "pchome", searchKeyword: "陶瓷保溫杯 1000ml", fallbackKeyword: "保溫杯",
          productId: "AA-BB01", productName: "目前商品" };
      }
      return message.type === "DEHYPE_GET_PAGE_STATE" ? pageState : undefined;
    });
    button("#compare-prices-button").click();
    await vi.waitFor(() => expect(element("#price-median").textContent).toBe("NT$400"), { timeout: 2500 });
    expect(tabsCreate).toHaveBeenCalledWith({ active: false, url: "https://24h.pchome.com.tw/search/%E4%BF%9D%E6%BA%AB%E6%9D%AF" });
    expect(tabsRemove.mock.calls).toEqual([[83], [84]]);
    expect(element("#price-status").textContent).toContain("關鍵字「保溫杯」");
    expect(element("#price-listings").textContent).toContain("第二款保溫杯");
    expect(element("#price-listings").textContent).not.toContain("目前商品");
  });
});

function successAnalysis(analysisId: string) {
  return {
    state: "success",
    analysisId,
    result: {
      productName: "Wireless USB-C Headphones",
      status: "matched",
      explanation: "The required facts match.",
      budget: { status: "matched", explanation: "Within budget." },
      mustHave: [{ requirement: "USB-C", status: "matched", explanation: "Listed." }],
      niceToHave: [],
      exclude: [],
    },
  };
}

function element(selector: string): HTMLElement { return document.querySelector<HTMLElement>(selector)!; }
function input(selector: string): HTMLInputElement { return document.querySelector<HTMLInputElement>(selector)!; }
function textarea(selector: string): HTMLTextAreaElement { return document.querySelector<HTMLTextAreaElement>(selector)!; }
function button(selector: string): HTMLButtonElement { return document.querySelector<HTMLButtonElement>(selector)!; }
function fieldset(): HTMLFieldSetElement { return document.querySelector<HTMLFieldSetElement>("#user-need-fields")!; }
function form(): HTMLFormElement { return document.querySelector<HTMLFormElement>("#user-need-form")!; }

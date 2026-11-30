import { describe, expect, it } from "vitest";

import { createDecisionEvent, createDecisionSession } from "./decisionReplay";
import { buildDecisionTrace } from "./decisionTrace";

function view(productId: string, name: string, price: string, timestamp: number, durationMs: number) {
  return createDecisionEvent("PRODUCT_VIEW", timestamp, {
    productId,
    product: {
      productId,
      url: `https://www.temu.com/ca/${productId}-g-${productId}.html`,
      name,
      currentPrice: price,
      viewedAt: timestamp,
      ...(productId === "b"
        ? { persuasion: [{
            elemId: "scarcity-1",
            persuasionType: "scarcity",
            strength: "rule-detected" as const,
            originalText: "Only 3 left",
            neutralized: false,
          }] }
        : {}),
    },
    durationMs,
  });
}

describe("buildDecisionTrace", () => {
  it("compares the price at the latest Taiwan buy click in TWD", () => {
    const session = createDecisionSession(100);
    session.intent = { budget: "400" };
    const product = { productId: "shopee:12.34", url: "https://shopee.tw/product/12/34",
      name: "保溫杯", retailer: "shopee" as const, viewedAt: 200 };
    session.events = [
      createDecisionEvent("PRODUCT_VIEW", 200, { productId: product.productId, product: { ...product, currentPrice: "NT$290" } }),
      createDecisionEvent("ADD_TO_CART", 300, { productId: product.productId, product: { ...product, currentPrice: "NT$290" } }),
      createDecisionEvent("CHECKOUT", 400, { productId: product.productId, product: { ...product, currentPrice: "NT$450" } }),
    ];
    expect(buildDecisionTrace(session)).toMatchObject({ finalPrice: 450, finalPriceLabel: "NT$450",
      budgetAlignment: { currency: "TWD", difference: -50, status: "over-budget" } });
    session.intent = { budget: "400", budgetCurrency: "USD" };
    expect(buildDecisionTrace(session).budgetAlignment).toEqual({ budget: 400, currency: "USD", status: "unknown" });
  });

  it.each(["amazon", "ebay"] as const)("keeps replay budget unknown for a TWD budget on %s in USD", (retailer) => {
    const session = createDecisionSession(100);
    session.intent = { budget: "1000", budgetCurrency: "TWD" };
    const product = { productId: `${retailer}:123`, url: `https://www.${retailer}.com`,
      name: "Bottle", retailer, viewedAt: 200, currentPrice: "USD 50" };
    session.events = [createDecisionEvent("ADD_TO_CART", 200, { productId: product.productId, product })];
    expect(buildDecisionTrace(session).budgetAlignment).toEqual({ budget: 1000, currency: "TWD", status: "unknown" });
    session.intent = { budget: "40", budgetCurrency: "USD" };
    expect(buildDecisionTrace(session).budgetAlignment).toMatchObject({ status: "over-budget", difference: -10 });
  });

  it("computes deterministic journey metrics", () => {
    const session = createDecisionSession(1000);
    session.intent = { budget: "$30" };
    session.events = [
      view("a", "Product A", "$19.99", 1000, 20_000),
      view("b", "Product B", "$29.99", 21_000, 35_000),
      view("c", "Product C", "$49.99", 57_000, 15_000),
      view("b", "Product B", "$29.99", 73_000, 10_000),
      createDecisionEvent("ADD_TO_CART", 84_000, {
        productId: "b",
        product: {
          productId: "b",
          url: "https://www.temu.com/ca/b-g-b.html",
          name: "Product B",
          currentPrice: "$29.99",
          viewedAt: 73_000,
        },
      }),
    ];

    const trace = buildDecisionTrace(session);
    const productB = trace.products.find((product) => product.productId === "b");

    expect(trace.sequence).toEqual(["a", "b", "c", "b"]);
    expect(trace.totalDecisionTimeMs).toBe(80_000);
    expect(trace.comparisonCount).toBe(3);
    expect(trace.revisitCount).toBe(1);
    expect(trace.finalProductId).toBe("b");
    expect(trace.finalPrice).toBe(29.99);
    expect(trace.budgetAlignment).toMatchObject({ status: "within-budget", difference: 0.01 });
    expect(productB).toMatchObject({
      totalViewDurationMs: 45_000,
      viewCount: 2,
      attentionShare: 0.5625,
      addedToCart: true,
      persuasionSignals: ["scarcity"],
    });
    expect(trace.persuasionSignals).toEqual([
      { persuasionType: "scarcity", count: 2, productIds: ["b"] },
    ]);
  });

  it("does not invent a final choice or duration from incomplete data", () => {
    const session = createDecisionSession(1000);
    session.events = [
      createDecisionEvent("PRODUCT_VIEW", 1000, {
        productId: "unknown",
        product: { productId: "unknown", url: "https://example.test", name: "Unknown", viewedAt: 1000 },
      }),
      createDecisionEvent("CHECKOUT", 2000),
    ];

    expect(buildDecisionTrace(session)).toMatchObject({
      totalDecisionTimeMs: 0,
      comparisonCount: 0,
      revisitCount: 0,
    });
    expect(buildDecisionTrace(session).finalProductId).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import { createTaiwanReplayAdapter } from "./taiwanReplayAdapter";
import { findTaiwanNeutralizationTargets, readTaiwanProductCopy, usableTaiwanRewrite } from "./taiwanNeutralization";
import { productPageRetailer, readPromotionPage } from "./promotionPageAdapters";
import { readTaiwanSearchProducts } from "./taiwanSearchAdapter";
import { applyInlineRebuild } from "../content/inlineRebuilder";
import { taiwanReplayAction } from "../content/decisionReplayRecorder";
import { productSnapshotFromInfo } from "../shared/decisionReplay";
import { evaluateTaiwanNeedMatch } from "../shared/taiwanNeedMatch";
import { emptyUserNeed, loadUserNeed, saveUserNeed } from "../shared/userNeed";
import { readTaiwanSearchLocation, summarizeTaiwanPriceSearch, taiwanSearchUrl } from "../shared/taiwanPriceSearch";
import { readEbayItemSpecifics } from "./usProductAdapter";

const amazonPage = `<main id="dp"><h1 id="title"><span id="productTitle">Best Seller Insulated Bottle 32 oz</span></h1>
  <div id="corePriceDisplay_desktop_feature_div"><span class="a-price priceToPay"><span class="a-offscreen">TWD791.41</span></span>
    <span class="a-price a-text-price"><span class="a-offscreen">TWD1,319.23</span></span><span class="savingsPercentage">-40%</span></div>
  <div id="feature-bullets"><ul class="a-unordered-list"><li><span class="a-list-item">Limited-time deal: stainless steel bottle</span></li><li><span class="a-list-item">Capacity 32 oz</span></li></ul></div>
  <div id="dealBadge_feature_div">Limited-time deal</div><div id="availability"><span class="a-color-price">Only 3 left in stock</span></div>
  <div id="inline-twister-row-color_name"><span class="inline-twister-dim-title-value">Blue</span></div><input type="submit" id="add-to-cart-button" value="Add to cart"></main>`;

const ebayPage = `<main><div class="x-item-title"><h1>Insulated Bottle 600ml</h1></div>
  <div class="x-price-section"><div class="x-price-primary">US $33.59</div><div class="x-price-approx">Approximately NT$1,106</div>
    <span class="x-price-transparency--discount">Was US $41.99 (20% off)</span><span>Sale ends in: 4h</span></div>
  <div class="x-msku-evo"><button class="listbox-button__control"><span class="btn__text">600ML</span></button><div role="option" aria-selected="true">600ML selected</div></div>
  <div class="d-item-description"><p>Premium quality stainless steel bottle.</p><iframe src="https://example.test/description"></iframe></div>
  <div class="ux-layout-section-evo__item--description-list"><dl class="ux-labels-values"><dt>Condition</dt><dd>New</dd></dl></div>
  <a href="#buy" id="binBtn_btn_1">Buy It Now</a><a href="#cart" id="atcBtn_btn_1">Add to cart</a></main>`;

describe("Amazon.com and eBay.com", () => {
  it.each([
    ["amazon", "https://www.amazon.com/Bottle/dp/B0DPXYBWPD?tag=tracking", amazonPage, "TWD 791.41", "Blue"],
    ["ebay", "https://www.ebay.com/itm/Bottle/366731036386?hash=tracking", ebayPage, "USD 33.59", "600ML"],
  ] as const)("reads, neutralizes, restores and records %s product pages", (retailer, url, html, price, variant) => {
    document.body.innerHTML = html;
    const root = document.querySelector("main")!;
    expect(productPageRetailer(url)).toBe(retailer);
    const original = root.outerHTML;
    const snapshot = readPromotionPage(document, url);
    expect(snapshot).toMatchObject({ currentPrice: price, variant, prices: { current: price } });
    expect(snapshot.lines.length).toBeGreaterThan(0);
    const copies = readTaiwanProductCopy(root, retailer);
    expect(copies.find((copy) => copy.field === "description")?.value).toContain("stainless steel");
    const replay = productSnapshotFromInfo(url, createTaiwanReplayAdapter(retailer).extractProductInfo(document, url));
    expect(replay).toMatchObject({ retailer, currentPrice: price, selectedVariant: variant });
    expect(replay.url).not.toContain("tracking");
    const need = evaluateTaiwanNeedMatch({ name: snapshot.product, price: snapshot.currentPrice, marketplace: true, description: copies[1]?.value }, {
      budgetCurrency: retailer === "amazon" ? "TWD" : "USD", minBudget: null, maxBudget: 1000, mustHave: ["stainless steel"], niceToHave: [], exclude: [],
    });
    expect(need.budget?.status).toBe("matched");
    expect(need.mustHave[0]?.status).toBe("matched");
    const handle = applyInlineRebuild(document, undefined, { source: "structural", preservedProductSurface: root,
      findNeutralizationTargets: () => findTaiwanNeutralizationTargets(root, retailer), onRestore() {} });
    expect(handle.suppressedElementCount + handle.rewrittenElementCount).toBeGreaterThan(0);
    const cart = root.querySelector("#add-to-cart-button, #atcBtn_btn_1")!;
    expect(cart.closest('[data-dehype-suppressed]')).toBeNull();
    expect(taiwanReplayAction(cart)).toBe("ADD_TO_CART");
    handle.restore();
    expect(root.outerHTML).toBe(original);
  });

  it("uses the visible Amazon buy box price for budget matching and replay", () => {
    const url = "https://www.amazon.com/dp/B0DPXYBWPD";
    document.body.innerHTML = `<main id="dp"><h1 id="productTitle">Insulated Bottle</h1>
      <form id="addToCart"><div id="corePrice_feature_div">
        <span class="a-price"><span class="a-offscreen">TWD791.41</span></span>
        <span class="a-price a-text-price"><span class="a-offscreen">TWD1,319.23</span></span>
        <div hidden><span class="a-price"><span class="a-offscreen">TWD1.00</span></span></div>
      </div></form>
      <form id="unrelated"><span id="price_inside_buybox">TWD99.00</span></form></main>`;
    const snapshot = readPromotionPage(document, url);
    expect(snapshot.currentPrice).toBe("TWD 791.41");
    const need = evaluateTaiwanNeedMatch({ name: snapshot.product, price: snapshot.currentPrice, marketplace: true }, {
      budgetCurrency: "TWD", minBudget: null, maxBudget: 800, mustHave: [], niceToHave: [], exclude: [],
    });
    expect(need.budget?.status).toBe("matched");
    const replay = productSnapshotFromInfo(url, createTaiwanReplayAdapter("amazon").extractProductInfo(document, url));
    expect(replay.currentPrice).toBe("TWD 791.41");

    document.querySelector("#addToCart")?.setAttribute("hidden", "");
    expect(readPromotionPage(document, url).currentPrice).toBeUndefined();
  });

  it("uses Amazon’s visible sale price when the buy box lists Prime and general offers", () => {
    const url = "https://www.amazon.com/dp/B0CNQ6S8QD";
    document.body.innerHTML = `<main id="dp"><h1 id="productTitle">Bottle sleeve</h1>
      <div id="corePrice_feature_div">
        <span class="a-price"><span class="a-offscreen">TWD158.02</span></span>
        <span class="a-price"><span class="a-offscreen">TWD197.60</span></span>
      </div>
      <div id="corePriceDisplay_desktop_feature_div">
        <span class="a-price priceToPay"><span class="a-offscreen"></span><span aria-hidden="true"><span>TWD158</span><span>.</span><span>02</span></span></span>
        <div hidden><span class="a-price priceToPay"><span class="a-offscreen">TWD197.60</span></span></div>
      </div></main>`;
    expect(readPromotionPage(document, url).currentPrice).toBe("TWD 158.02");
    const summary = document.querySelector("#corePriceDisplay_desktop_feature_div")!;
    summary.querySelector("[aria-hidden]")!.textContent = "TWD131.63";
    expect(createTaiwanReplayAdapter("amazon").extractProductInfo(document, url).currentPrice?.value).toBe("TWD 131.63");
    summary.remove();
    expect(readPromotionPage(document, url).currentPrice).toBeUndefined();
  });

  it("reads eBay’s fixed price before ‘or Best Offer’, without using converted prices or shipping", () => {
    const url = "https://www.ebay.com/itm/257182199533";
    document.body.innerHTML = ebayPage.replace(
      '<div class="x-price-primary">US $33.59</div>',
      '<div class="x-price-primary"><span class="x-price-primary__price"><span class="ux-textspans">US $47.49</span></span>' +
        '<span class="x-price-primary__orBestOffer">or Best Offer</span></div>',
    ).replace("Approximately NT$1,106", "Approximately NT$1,564");
    const product = readPromotionPage(document, url);
    expect(product.currentPrice).toBe("USD 47.49");
    expect(createTaiwanReplayAdapter("ebay").extractProductInfo(document, url).currentPrice?.value).toBe("USD 47.49");
    const budget = { ...emptyUserNeed(), budgetCurrency: "TWD" as const, maxBudget: 2000 };
    expect(evaluateTaiwanNeedMatch({ name: product.product, price: product.currentPrice, marketplace: true }, budget).budget)
      .toMatchObject({ status: "unknown", explanation: expect.stringContaining("item price is in USD") });
    document.querySelector(".x-price-primary__price")!.textContent = "US $47.49 to US $125.00";
    expect(readPromotionPage(document, url).currentPrice).toBeUndefined();
  });

  it("keeps a Taiwan budget in TWD after switching to Amazon and eBay", async () => {
    const values: Record<string, unknown> = {};
    const storage = { get: async () => values, set: async (next: Record<string, unknown>) => Object.assign(values, next) };
    await saveUserNeed(storage, { ...emptyUserNeed(), budgetCurrency: "TWD", maxBudget: 1000 });
    const pages = [
      ["https://www.momoshop.com.tw/product/123", '<main id="goodsDetail"><h1>保溫瓶</h1><div class="primary-price">NT$750</div></main>', "matched"],
      ["https://www.amazon.com/dp/B0DPXYBWPD", amazonPage.replace("TWD791.41", "$50.00"), "unknown"],
      ["https://www.ebay.com/itm/366731036386", ebayPage, "unknown"],
      ["https://www.amazon.com/dp/B0DPXYBWPD", amazonPage, "matched"],
    ] as const;
    for (const [url, markup, expected] of pages) {
      document.body.innerHTML = markup;
      const page = readPromotionPage(document, url);
      const budget = await loadUserNeed(storage);
      expect(budget).toMatchObject({ budgetCurrency: "TWD", maxBudget: 1000 });
      const result = evaluateTaiwanNeedMatch({ name: page.product, price: page.preview?.price ?? page.currentPrice, marketplace: !url.includes("momoshop") }, budget!);
      expect(result.budget?.status).toBe(expected);
      if (expected === "unknown") expect(result.budget?.explanation).toContain("item price is in USD");
    }
    const legacy = evaluateTaiwanNeedMatch({ name: "Bottle", price: "USD 50", marketplace: true },
      { ...emptyUserNeed(), maxBudget: 1000 });
    expect(legacy.budget).toMatchObject({ status: "unknown", explanation: expect.stringContaining("Choose the currency") });
  });

  it("parses eBay item specifics and skips auction-only prices", () => {
    document.body.innerHTML = ebayPage;
    expect(readEbayItemSpecifics(document.querySelector("main")!)).toBe("Condition: New");
    document.querySelector("#binBtn_btn_1")?.remove();
    document.querySelector("main")?.insertAdjacentHTML("beforeend", '<button id="bidBtn_btn_1">Place bid</button>');
    expect(readPromotionPage(document, "https://www.ebay.com/itm/366731036386").currentPrice).toBeUndefined();
  });

  it("reads the public eBay item-specific columns and keeps only useful facts", () => {
    document.body.innerHTML = `<main><dl class="ux-layout-section-evo__item--description-list">
      <div class="ux-layout-section-evo__col"><dt>Condition</dt><dd>New: A brand-new unused item.</dd></div>
      <div class="ux-layout-section-evo__col"><dt>Material</dt><dd>Stainless Steel</dd></div>
      <div class="ux-layout-section-evo__col"><dt>Color</dt><dd>Does Not Apply</dd></div>
      <div class="ux-layout-section-evo__col"><dt>Seller email</dt><dd>seller@example.com</dd></div></dl></main>`;
    expect(readEbayItemSpecifics(document.querySelector("main")!)).toBe("Condition: New\nMaterial: Stainless Steel");
  });

  it("keeps Amazon currencies separate and excludes sponsored and reference prices", () => {
    document.body.innerHTML = [["B0DPXYBWPD", "TWD 791.41", ""], ["B0DPXYBWPE", "$29.99", ""],
      ["B0DPXYBWPF", "$49.99", ""], ["B0DPXYBWPG", "$4.00", '<span class="puis-sponsored-label-text">Sponsored</span>']]
      .map(([id, price, ad]) => `<div data-component-type="s-search-result" data-asin="${id}"><h2>Bottle</h2>${ad}<span class="a-price"><span class="a-offscreen">${price}</span></span><span class="a-price a-text-price"><span class="a-offscreen">$99.00</span></span></div>`).join("");
    const products = readTaiwanSearchProducts(document, "amazon");
    expect(products).toHaveLength(3);
    const result = summarizeTaiwanPriceSearch("amazon", "bottle", "Bottle", products, undefined, "USD");
    expect(result).toMatchObject({ min: 29.99, max: 49.99, referenceCurrency: "USD" });
    expect(result?.products.every((product) => product.currency === "USD")).toBe(true);
  });

  it("uses only fixed-price eBay search cards without price ranges or promotions", () => {
    document.body.innerHTML = `<ul><li class="s-card"><a href="https://www.ebay.com/itm/366731036386"><div class="s-card__title">Insulated Bottle</div></a><span class="s-card__price">US $33.59</span></li>
      <li class="s-card"><a href="https://www.ebay.com/itm/366731036387"><div class="s-card__title">Auction Bottle</div></a><span class="s-card__price">US $3.59</span><div class="s-card__attribute-row">2 bids</div></li>
      <li class="s-card"><a href="https://www.ebay.com/itm/366731036388"><div class="s-card__title">Variant Bottle</div></a><span class="s-card__price">US $2.99 to US $39.99</span></li></ul>`;
    expect(readTaiwanSearchProducts(document, "ebay").map(({ price }) => price)).toEqual([33.59]);
    expect(new URL(taiwanSearchUrl("ebay", "insulated bottle")).searchParams.get("LH_BIN")).toBe("1");
    expect(readTaiwanSearchLocation(taiwanSearchUrl("amazon", "insulated bottle"))).toEqual({ retailer: "amazon", keyword: "insulated bottle" });
    expect(productPageRetailer("https://www.amazon.com/gp/cart/view.html")).toBeUndefined();
    expect(productPageRetailer("https://www.ebay.com/itm/366731036386/checkout")).toBeUndefined();
  });

  it("lets known sales phrases change without losing model numbers or specifications", () => {
    expect(usableTaiwanRewrite("Best Seller Insulated Bottle 32 oz", "Insulated Bottle 32 oz", "amazon")).toBe("Insulated Bottle 32 oz");
    expect(usableTaiwanRewrite("Best Seller Insulated Bottle 32 oz", "Insulated Bottle 24 oz", "amazon")).toBeUndefined();
  });
});

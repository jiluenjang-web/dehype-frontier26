import { describe, expect, it } from "vitest";
import { createTaiwanReplayAdapter } from "./taiwanReplayAdapter";
import { readPromotionPage } from "./promotionPageAdapters";
import { isAuditSnapshot } from "../shared/promotionAudit";
import { evaluateOffer } from "../shared/structuredOffers";

const shopeeUrl = "https://shopee.tw/product/123/456";
const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("promotion page routing", () => {
  it("routes a Temu offer through the existing reader", () => {
    const page = parse('<h1>Tote</h1><p data-testid="coupon-banner">Save $10 with a coupon</p>');
    expect(readPromotionPage(page, "https://www.temu.com/tote-g-123.html")).toMatchObject({
      product: "Tote",
      lines: [{ role: "claim", text: "Save $10 with a coupon" }],
    });
  });

  it("does not record a Shopee title displayed before its product briefing loads", () => {
    const page = parse("<main><h1>待載入的吸管</h1><p>看起來您尚未登入。請登入以繼續。</p></main>");
    expect(() => createTaiwanReplayAdapter("shopee").extractProductInfo(page, shopeeUrl)).toThrow("fully loaded");
  });

  it.each([shopeeUrl, "https://www.shopee.tw/環保杯-i.123.456?sp_atk=test"])(
    "reads a Shopee product preview at %s",
    (url) => {
      const page = parse(`<main><section class="product-briefing"><h1>環保杯</h1>
        <button class="product-variation product-variation--selected">藍色</button>
        <span itemprop="price">NT$299</span>
        <form><span itemprop="price">NT$1</span></form>
      </section></main>`);
      const snapshot = readPromotionPage(page, url);
      expect(isAuditSnapshot(snapshot)).toBe(true);
      expect(snapshot).toEqual({
        product: "環保杯", variant: "藍色", lines: [],
        preview: { platform: "shopee", price: "NT$299" },
      });
    },
  );

  it.each([
    "https://shopee.tw/cart",
    "https://shopee.tw/search?keyword=abc",
    "https://shopee.tw/product/123/456/checkout",
    "https://shopee.tw.example.test/product/123/456",
    "invalid URL",
  ])("rejects non-product or unrelated URLs %s", (url) => {
    expect(() => readPromotionPage(parse("<main><h1>環保杯</h1></main>"), url)).toThrow(
      "請開啟支援的商品頁",
    );
  });

  it("omits an unselected variant and an ambiguous price", () => {
    const page = parse(`<section class="product-briefing"><h1>環保杯</h1>
      <button class="product-variation">藍色</button>
      <span itemprop="price">$299</span><span itemprop="price">$599</span>
    </section>`);
    expect(readPromotionPage(page, shopeeUrl)).toEqual({
      product: "環保杯", lines: [], preview: { platform: "shopee" },
    });
  });

  it("reads the current Shopee layout, including a changed variant and seller-labelled mini vouchers", () => {
    const page = parse(`<section class="flex card"><h1 class="auau1S">測試手機殼</h1>
      <section><div class="pyzxvq">$169</div></section>
      <section class="mini-vouchers"><h2 class="mini-vouchers__label">賣場優惠券</h2>
        <div class="mini-voucher-with-popover"><span>現折$10</span></div>
        <div class="mini-voucher-with-popover"><span>現折$5</span></div>
      </section>
      <section><h2>規格</h2><button class="selection-box-unselected">15 Pro</button></section>
      <p>如果訂單未能準時配達，您可以領取 $30 優惠券作為補償</p>
    </section><section><div class="pyzxvq">$999</div></section>`);
    const before = readPromotionPage(page, shopeeUrl);
    expect(before.variant).toBeUndefined();
    expect(before.preview).toMatchObject({
      price: "$169", offers: [
        { issuer: "seller", benefit: { unit: "TWD", value: 10 }, evidence: "賣場優惠券 現折$10" },
        { issuer: "seller", benefit: { unit: "TWD", value: 5 }, evidence: "賣場優惠券 現折$5" },
      ],
    });
    page.querySelector("button")?.setAttribute("class", "selection-box-selected");
    page.querySelector(".pyzxvq")!.textContent = "$239";
    expect(readPromotionPage(page, shopeeUrl)).toMatchObject({ variant: "15 Pro", preview: { price: "$239" } });
  });

  it("asks the user to retry when product details have not loaded", () => {
    expect(() => readPromotionPage(parse("<main></main>"), shopeeUrl)).toThrow("尚未讀取");
  });

  it("reads open Shopee voucher details individually and replaces collapsed amount-only badges", () => {
    const page = parse(`<section class="card"><h1 class="auau1S">測試手機殼</h1>
      <section class="mini-vouchers"><h2 class="mini-vouchers__label">賣場優惠券</h2>
        <div class="mini-voucher-with-popover"><span>現折$10</span></div>
        <div class="mini-voucher-with-popover"><span>現折$5</span></div>
      </section>
      <div role="tooltip" hidden><div class="voucher-ticket-list">
        <div class="voucher-ticket-list__header">賣場優惠券</div>
        <div class="voucher-ticket-list__list">
          <div data-testid="voucher-card"><div data-testid="vcMainTitle">折$10</div>
            <p data-testid="vcSubtitle">低消 $99</p><div>新客折價券</div>
            <div>有效日期: 2026.12.15</div><button>領取</button></div>
          <div data-testid="voucher-card"><div data-testid="vcMainTitle">折$10</div>
            <p data-testid="vcSubtitle">低消 $199</p><button>領取</button></div>
          <div data-testid="voucher-card"><div data-testid="vcMainTitle">折$5</div>
            <p data-testid="vcSubtitle">低消 $10</p><button>領取</button></div>
        </div>
      </div></div>
    </section>`);
    const collapsed = readPromotionPage(page, shopeeUrl).preview?.offers;
    expect(collapsed).toHaveLength(2);
    expect(collapsed?.every((offer) => offer.minimumTwd === undefined)).toBe(true);

    page.querySelector('[role="tooltip"]')?.removeAttribute("hidden");
    const offers = readPromotionPage(page, shopeeUrl).preview?.offers;
    expect(offers).toHaveLength(3);
    expect(offers?.map((offer) => [offer.benefit?.value, offer.minimumTwd])).toEqual([[10, 99], [10, 199], [5, 10]]);
    expect(offers?.[0]).toMatchObject({ issuer: "seller", expiresText: "2026.12.15", requirements: ["claim", "account"] });
  });

  it("reads visible product offers without pulling form or recommendation wording into the result", () => {
    const page = parse(`<main><section class="product-briefing"><h1>環保杯</h1>
      <div data-testid="voucher-card"><span>賣場優惠券</span><span>滿$399 折$30</span>
      <span hidden>低消$999</span></div>
      <p>10% 蝦幣回饋</p>
      <form><p>蝦皮優惠券 滿$999 折$200</p></form></section>
      <aside><p data-testid="voucher-card">其他商品優惠券 折$88</p></aside></main>`);
    const snapshot = readPromotionPage(page, shopeeUrl);
    expect(snapshot.preview?.offers).toMatchObject([
      { evidence: "賣場優惠券 滿$399 折$30", minimumTwd: 399, benefit: { unit: "TWD", value: 30 } },
      { kind: "reward", evidence: "10% 蝦幣回饋" },
    ]);
    expect(isAuditSnapshot(snapshot)).toBe(true);
  });

  it.each([
    "https://www.momoshop.com.tw/goods/GoodsDetail.jsp?i_code=12345&source=product",
    "https://m.momoshop.com.tw/goods.momo?i_code=12345",
  ])("reads current momo product and terms on %s", (url) => {
    const page = parse(`<main><section id="goodsDetail"><h1>保溫瓶</h1>
      <div role="radiogroup"><button aria-checked="true">藍色</button><button aria-checked="false">白色</button></div>
      <span data-testid="price">NT$899</span>
      <div data-testid="momo-promotion">單品折價券 滿$1,000折$80 排除特價商品 不可與其他優惠合併使用</div>
      <div data-testid="momo-promotion">活動期間累計滿$2,000登記送100mo點，限500名</div>
    </section></main>`);
    const first = readPromotionPage(page, url);
    expect(first).toMatchObject({ product: "保溫瓶", variant: "藍色", preview: { platform: "momo", price: "NT$899" } });
    const offers = first.preview?.offers ?? [];
    expect(offers).toMatchObject([
      { kind: "instant-discount", scope: "item", minimumTwd: 1000, requirements: ["excluded-items", "no-stacking"] },
      { kind: "reward", scope: "unknown", minimumTwd: 2000, benefit: { unit: "points", value: 100 },
        pointLabel: "mo點", requirements: ["register", "quota", "cumulative"] },
    ]);
    expect(evaluateOffer(offers[0]!)).toBe("unknown");
    expect(evaluateOffer(offers[0]!, { eligibleSubtotalsTwd: { item: 899, order: 2000 } })).toBe("ineligible");
    const [blue, white] = page.querySelectorAll("[aria-checked]");
    blue?.setAttribute("aria-checked", "false");
    white?.setAttribute("aria-checked", "true");
    expect(readPromotionPage(page, url).variant).toBe("白色");
  });

  it("reads PChome's product and distinguishes payment, registration and point benefits", () => {
    const page = parse(`<main><section data-regression="prod_info">
      <h1 data-regression="prod_info_name">電動工具</h1>
      <div data-regression="prod_redPrice">$188</div><del data-regression="prodPage_originalPrice">$299</del>
      <div data-regression="prod_discount_title">指定品 滿$499享88折</div>
      <ul>
        <li data-regression="prod_promoItem"><span>登記送</span><p>指定信用卡單筆滿$1,000送100P幣，限量登錄</p></li>
        <li data-regression="prod_promoItem">登記抽 單筆滿1,111元抽1,111P幣</li>
        <li data-regression="prod_promoItem">P幣可折抵50P幣</li>
      </ul>
    </section></main>`);
    const snapshot = readPromotionPage(page, "https://24h.pchome.com.tw/prod/DEBMIF-A900B9ECC");
    expect(isAuditSnapshot(snapshot)).toBe(true);
    expect(snapshot.preview).toMatchObject({
      platform: "pchome", price: "$188", offers: [
        { kind: "instant-discount", minimumTwd: 499, benefit: { unit: "percent", value: 12 } },
        { kind: "reward", scope: "order", minimumTwd: 1000, benefit: { unit: "points", value: 100 },
          pointLabel: "P幣", requirements: ["register", "payment-method", "quota"] },
        { kind: "reward", minimumTwd: 1111, requirements: ["register", "lottery"] },
        { kind: "instant-discount", benefit: { unit: "points", value: 50 }, pointLabel: "P幣" },
      ],
    });
    expect(snapshot.preview?.offers?.[2]?.benefit).toBeUndefined();
    expect(snapshot.variant).toBeUndefined();
  });

  it("records the marked momo desktop variant and ignores other spec buttons", () => {
    const page = parse(`<main><div>
      <div data-testid="goods-info"><h1 data-testid="goods-name-content">保溫瓶</h1></div>
      <div data-testid="price-primary-row"><span class="font-price">899</span></div>
      <button data-testid="spec-button-LPL(丁香嫩紫)">LPL(丁香嫩紫)
        <i style="background-image: url(https://image.momoshop.com.tw/ecm/img/cmm/prdSelect.png)"></i>
      </button>
      <button data-testid="spec-button-LPK(珊瑚柔粉)">LPK(珊瑚柔粉)</button>
    </div></main>`);
    const replay = createTaiwanReplayAdapter("momo");
    const url = "https://www.momoshop.com.tw/product/8881689";
    expect(replay.extractProductInfo(page, url)).toMatchObject({ selectedVariant: "LPL(丁香嫩紫)", currentPrice: { value: "NT$899" } });
    page.querySelector('[data-testid^="spec-button-LPK"]')!.append(page.querySelector("i")!);
    expect(replay.extractProductInfo(page, url).selectedVariant).toBe("LPK(珊瑚柔粉)");
  });

  it("reads momo's current desktop product route and distinguishes an explicit exclusion from a card reward", () => {
    const page = parse(`<main><div>
      <div data-testid="goods-info"><div data-testid="goods-name-content">測試寵物餐盒</div></div>
      <div data-testid="price-primary-row"><span class="font-price"><span>759</span></span><span>元</span></div>
      <div class="py-5">
        <div class="flex-1"><span>特惠商品，不適用折價券</span></div>
        <a href="/edm/example">刷mo卡享3%，回饋上限翻倍至2千</a>
      </div>
    </div></main>`);
    const snapshot = readPromotionPage(page, "https://www.momoshop.com.tw/product/14202513");
    expect(isAuditSnapshot(snapshot)).toBe(true);
    expect(snapshot).toMatchObject({
      product: "測試寵物餐盒", preview: { platform: "momo", price: "759 元", offers: [
        { kind: "instant-discount", itemExcluded: true, scope: "item", evidence: "特惠商品，不適用折價券" },
        { kind: "reward", benefit: { unit: "percent", value: 3 }, requirements: ["payment-method"] },
      ] },
    });
    const excluded = snapshot.preview!.offers![0]!;
    expect(evaluateOffer(excluded, { observedProduct: true })).toBe("ineligible");
    expect(evaluateOffer(excluded)).toBe("unknown");
  });

  it.each([
    "https://www.momoshop.com.tw/goods/GoodsDetail.jsp",
    "https://m.momoshop.com.tw/edm.momo?i_code=123",
    "https://24h.pchome.com.tw/activity/24power",
    "https://24h.pchome.com.tw/prod/DEBMIF-A900B9ECC/checkout",
  ])("leaves unsupported and activity pages to the manual fallback: %s", (url) => {
    expect(() => readPromotionPage(parse("<main><h1>商品</h1></main>"), url)).toThrow("貼上優惠條款");
  });
});

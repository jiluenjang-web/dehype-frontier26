import { describe, expect, it } from "vitest";
import { readTaiwanSearchProducts } from "../extension/src/adapters/taiwanSearchAdapter";
import { readTaiwanSearchLocation, summarizeTaiwanPriceSearch, taiwanSearchFallbackKeyword, taiwanSearchKeyword, taiwanSearchUrl } from "../extension/src/shared/taiwanPriceSearch";

describe("Taiwan price comparison search", () => {
  it("derives a local keyword and round-trips each official search URL", () => {
    const keyword = taiwanSearchKeyword("【熱銷推薦】象印 保溫杯 500ml 免運優惠");
    expect(keyword).toBe("象印 保溫杯 500ml");
    for (const retailer of ["shopee", "momo", "pchome"] as const) {
      expect(readTaiwanSearchLocation(taiwanSearchUrl(retailer, keyword))).toEqual({ retailer, keyword });
    }
    expect(readTaiwanSearchLocation("https://shopee.tw/verify/captcha")).toBeUndefined();
    expect(readTaiwanSearchLocation("https://24h.pchome.com.tw/search/%FF")).toBeUndefined();
    expect(readTaiwanSearchLocation("https://24h.pchome.com.tw.example/search/test")).toBeUndefined();
  });

  it.each([
    ["三層陶瓷彈蓋保溫瓶 1000ml", "保溫瓶"],
    ["ZOJIRUSHI 象印買1送1 彈蓋極簡霧面不銹鋼真空保溫保冷杯-480ml (SM-SK48EMD+SM-SK48EMD)", "保溫杯"],
  ])("keeps the product type when shortening %s", (title, expected) => {
    const exact = taiwanSearchKeyword(title);
    expect(exact).not.toContain("買1送1");
    expect(taiwanSearchFallbackKeyword(title, exact)).toBe(expected);
    expect(taiwanSearchFallbackKeyword(expected, expected)).toBeUndefined();
  });

  it("reads a split Shopee price and skips reference prices, duplicate listings and ambiguous prices", () => {
    document.body.innerHTML = `<main><ul class="shopee-search-item-result__items">
      <li data-sqe="item"><a href="https://shopee.tw/保溫杯-i.123.456?tracking=1"><h3>保溫杯 A</h3>
        <div><span>$</span><span>199</span></div><div class="line-through">$799</div></a></li>
      <li data-sqe="item"><a href="https://shopee.tw/product/123/456"><h3>同款商品</h3><div>$199</div></a></li>
      <li data-sqe="item"><a href="https://shopee.tw/product/123/457"><h3>多規格保溫杯</h3><div><span>$99</span> ~ <span>$199</span></div></a></li>
      <li data-sqe="item"><a href="https://shopee.tw/product/123/458"><h3>指定券保溫杯</h3><div>券後價 <span>$99</span></div></a></li>
      <li data-sqe="item"><a href="https://evil.example/product/123/459"><h3>外站商品</h3><div>$20</div></a></li>
    </ul></main>`;
    expect(readTaiwanSearchProducts(document, "shopee")).toEqual([
      { name: "保溫杯 A", price: 199, priceStr: "$199", currency: "TWD", productId: "123.456", productUrl: "https://shopee.tw/product/123/456" },
    ]);
  });

  it("reads the current momo card price, including same-site partner cards", () => {
    document.body.innerHTML = `<ul class="listAreaUl">
      <li class="listAreaLi"><a href="https://www.momoshop.com.tw/goods/GoodsDetail.jsp?i_code=123&track=yes">商品</a>
        <h3 class="prdName">雙層保溫杯</h3><p class="price"><del>$2,000</del><b>1,320</b></p></li>
      <li class="listAreaLi"><a href="https://www.momoshop.com.tw/TP/TP0001/goodsDetail/TP00010003">商品</a>
        <h3 class="prdName">聯名保溫杯</h3><p class="price"><b>878</b></p></li>
      <li class="listAreaLi"><div class="sponsor-tag">Ad</div><a href="https://www.momoshop.com.tw/product/124">商品</a>
        <h3 class="prdName">廣告保溫杯</h3><p class="price"><b>899</b></p></li>
    </ul>`;
    expect(readTaiwanSearchProducts(document, "momo").map(({ price, productId }) => [price, productId]))
      .toEqual([[1320, "123"], [878, "TP00010003"]]);
  });

  it("uses PChome current price, ignores the reference price, and excludes the original item from statistics", () => {
    document.body.innerHTML = `<section>${[
      ["AA-BC01", "$693", "$1,090"], ["AA-BC02", "$608", "$950"], ["AA-BC03", "$988", "$1,800"],
    ].map(([id, current, reference]) => `<a class="c-prodInfoV2__link" href="https://24h.pchome.com.tw/prod/${id}?ref=search">
      <div>滿1000折100</div><h3 data-regression="prod_name">保溫杯 ${id}</h3>
      <div><span data-regression="prod_price">${current}</span><span data-regression="prod_salePrice">${reference}</span></div></a>`).join("")}</section>`;
    const products = readTaiwanSearchProducts(document, "pchome");
    expect(summarizeTaiwanPriceSearch("pchome", "保溫杯", "保溫杯 AA-BC01", products, "AA-BC01")).toMatchObject({
      min: 608, median: 798, max: 988, products: [{ productId: "AA-BC02" }, { productId: "AA-BC03" }],
    });
  });
});

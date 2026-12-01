import { describe, expect, it } from "vitest";

import { TemuSearchAdapter } from "../extension/src/adapters/temuSearchAdapter";

describe("TemuSearchAdapter", () => {
  it("preserves the country, language and script in product search", () => {
    expect(new TemuSearchAdapter().buildSearchUrl("bottle", "https://www.temu.com/ca-zh-Hans/bottle-g-123.html"))
      .toBe("https://www.temu.com/ca-zh-Hans/search_result.html?search_key=bottle&search_method=user");
  });
  it("builds a locale-aware search URL", () => {
    const adapter = new TemuSearchAdapter();
    expect(adapter.buildSearchUrl("cat eye polish", "https://www.temu.com/ca/product-g-1.html"))
      .toBe("https://www.temu.com/ca/search_result.html?search_key=cat+eye+polish&search_method=user");
  });

  it("extracts product facts from rendered search cards", () => {
    const document = new DOMParser().parseFromString(`
      <ul>
        <li>
          <a aria-label="Cat eye polish" href="https://www.temu.com/ca/cat-eye-g-123.html">
            <span>$3.50 CAD</span>
          </a>
        </li>
      </ul>
    `, "text/html");
    const products = new TemuSearchAdapter().extractProducts(document);
    expect(products).toEqual([{
      name: "Cat eye polish",
      priceStr: "$3.50 CAD",
      price: 3.5,
      currency: "CAD",
      productId: "123",
      productUrl: "https://www.temu.com/ca/cat-eye-g-123.html",
    }]);
  });

  it("reads the price beside the image link in a newer Temu result card", () => {
    const document = new DOMParser().parseFromString(`<div class="goods-list">
      <div><div><a href="https://www.temu.com/ca-zh-Hans/one-g-1.html" aria-label="One"><img src="one"></a></div>
        <span>CA$3.50</span></div>
      <div><a href="https://www.temu.com/ca-zh-Hans/two-g-2.html" aria-label="Two">Two</a></div>
      <div><a href="https://www.temu.com/ca-zh-Hans/three-g-3.html" aria-label="Three">Three</a><span>CA$8.25</span></div>
    </div>`, "text/html");
    expect(new TemuSearchAdapter().extractProducts(document).map(({ price, productId }) => [productId, price]))
      .toEqual([["1", 3.5], ["3", 8.25]]);
  });

  it("reads each card price instead of the first price in the results container", () => {
    const document = new DOMParser().parseFromString(`
      <div class="goods-list">
        <div class="card"><a href="https://www.temu.com/ca/one-g-1.html" aria-label="One"><img src="one"><span>$3.50 CAD</span></a></div>
        <div class="card"><a href="https://www.temu.com/ca/two-g-2.html" aria-label="Two"><img src="two"><span>$8.25 CAD</span></a></div>
      </div>
    `, "text/html");
    const products = new TemuSearchAdapter().extractProducts(document);
    expect(products.map(({ price }) => price)).toEqual([3.5, 8.25]);
  });
});
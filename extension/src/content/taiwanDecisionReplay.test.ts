// @vitest-environment-options {"url":"https://shopee.tw/product/12/34"}
import { describe, expect, it, vi } from "vitest";
import { createTaiwanReplayAdapter } from "../adapters/taiwanReplayAdapter";
import { productSnapshotFromInfo, type DecisionEvent } from "../shared/decisionReplay";
import { DecisionReplayRecorder, taiwanReplayAction } from "./decisionReplayRecorder";

describe("Taiwan Decision Replay", () => {
  it.each([
    ["shopee", "https://shopee.tw/保溫杯-i.12.34?tracking=private#origin", "shopee:12.34",
      '<section class="card"><h1 class="auau1S">保溫杯</h1><span class="pyzxvq">$290</span><button class="selection-box-selected">深藍</button></section>'],
    ["momo", "https://m.momoshop.com.tw/goods.momo?i_code=1234&tracking=private", "momo:1234",
      '<main><div><div data-testid="goods-info"><div data-testid="goods-name-content">保溫杯</div></div><div class="primary-price"><span>$</span><span>290</span></div><del>$500</del><button data-testid="product-variant" aria-selected="true">深藍</button></div></main>'],
    ["pchome", "https://24h.pchome.com.tw/prod/AA-B123?tracking=private", "pchome:AA-B123",
      '<section data-regression="prod_info"><h1>保溫杯</h1><span data-regression="prod_redPrice">$290</span><ul><li class="c-detailCol__specItem--prodSpec"><button><span class="btn__outLine--grayDarkestSelect is-active">深藍</span></button></li><li class="c-detailCol__specItem--prodSpec"><button><span class="btn__outLine--grayDarkestSelect">霧櫻粉</span></button></li></ul></section>'],
  ] as const)("uses canonical IDs and TWD on %s", (retailer, url, id, html) => {
    document.body.innerHTML = html;
    const adapter = createTaiwanReplayAdapter(retailer);
    const snapshot = productSnapshotFromInfo(url, adapter.extractProductInfo(document, url), 1000);
    expect(snapshot).toMatchObject({ retailer, productId: id, currentPrice: "NT$290", selectedVariant: "深藍" });
    expect(snapshot.url).not.toMatch(/tracking|#origin/);
  });

  it("tracks variant changes and pauses the view while the page is hidden", () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    document.body.innerHTML = `<section class="card"><h1 class="auau1S">保溫杯</h1>
      <span class="pyzxvq">$290</span><button class="selection-box-selected">深藍</button>
      <div class="mini-vouchers">賣場券</div></section>`;
    const events: DecisionEvent[] = [];
    let now = 1000;
    const recorder = new DecisionReplayRecorder({ document, adapter: createTaiwanReplayAdapter("shopee"),
      now: () => now, sendEvent: (event) => events.push(event) });
    try {
      recorder.start();
      now = 1500;
      document.querySelector("button")!.textContent = "粉紅";
      document.querySelector(".pyzxvq")!.textContent = "$330";
      recorder.refresh();
      now = 2000;
      visibility.mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      now = 8000;
      recorder.refresh();
      expect(events).toHaveLength(3);
      expect(events[0]).toMatchObject({ action: "PRODUCT_VIEW", product: { retailer: "shopee", selectedVariant: "深藍", persuasion: [{ persuasionType: "promotion" }] } });
      expect(events[1]).toMatchObject({ action: "VARIANT_CHANGE", product: { currentPrice: "NT$330", selectedVariant: "粉紅" } });
      expect(events[2]).toMatchObject({ id: events[0]?.id, durationMs: 1000 });
      visibility.mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      expect(events[3]).toMatchObject({ action: "PRODUCT_VIEW", timestamp: 8000 });
    } finally {
      recorder.stop();
      visibility.mockRestore();
    }
  });

  it("corrects the same Shopee variant event when the site updates its price later", () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    document.body.innerHTML = `<section class="product-briefing"><h1>替換吸嘴</h1>
      <span class="pyzxvq">$40</span><button class="selection-box-selected">K2款吸嘴1入</button></section>`;
    const events: DecisionEvent[] = [];
    const recorder = new DecisionReplayRecorder({ document, adapter: createTaiwanReplayAdapter("shopee"),
      now: () => 1000, sendEvent: (event) => events.push(event) });
    try {
      recorder.start();
      document.querySelector("button")!.textContent = "硬PP吸管";
      recorder.refresh();
      document.querySelector(".pyzxvq")!.textContent = "$10";
      recorder.refresh();
      expect(events[2]).toMatchObject({ id: events[1]?.id, action: "VARIANT_CHANGE",
        product: { selectedVariant: "硬PP吸管", currentPrice: "NT$10" } });
    } finally {
      recorder.stop();
      visibility.mockRestore();
    }
  });

  it("recognizes explicit retail buttons and ignores navigation and disabled controls", () => {
    document.body.innerHTML = `<a id="cart-nav">購物車</a><button id="add" aria-label="加入購物車"><span>+</span></button>
      <button id="buy" data-regression="product_button_buyNow">→</button><button id="disabled" disabled>直接購買</button>
      <button id="direct">直接購買</button>`;
    expect(taiwanReplayAction(document.querySelector("#add span")!)).toBe("ADD_TO_CART");
    expect(taiwanReplayAction(document.querySelector("#buy")!)).toBe("CHECKOUT");
    expect(taiwanReplayAction(document.querySelector("#direct")!)).toBe("CHECKOUT");
    expect(taiwanReplayAction(document.querySelector("#cart-nav")!)).toBeUndefined();
    expect(taiwanReplayAction(document.querySelector("#disabled")!)).toBeUndefined();
  });
});

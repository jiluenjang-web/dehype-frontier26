// @vitest-environment-options {"url":"https://www.ebay.com/itm/366731036386"}
import { expect, it, vi } from "vitest";
import { rebuildCurrentProduct, restoreCurrentProduct } from "./index";

it("shows item specifics when eBay has no readable description and removes them on restore", async () => {
  document.body.innerHTML = `<main><div class="x-item-title"><h1>Bottle 600ml</h1></div>
    <div class="x-price-primary">US $33.59</div><button id="buy">Buy It Now</button>
    <dl class="ux-layout-section-evo__item--description-list">
      <div class="ux-layout-section-evo__col"><dt>Material</dt><dd>Stainless Steel</dd></div></dl></main>`;
  const original = document.querySelector("main")?.outerHTML;
  const buy = document.querySelector("#buy");
  const sendMessage = vi.fn(async () => undefined);
  vi.stubGlobal("chrome", { runtime: { sendMessage } });
  try {
    const result = await rebuildCurrentProduct();
    expect(result).toMatchObject({ type: "DEHYPE_REBUILD_CURRENT_PRODUCT_RESULT", source: "structural", appliedFields: ["description"],
      productInfo: { description: { value: "Material: Stainless Steel" } } });
    expect(document.querySelector('[data-dehype-listing-summary]')?.textContent).toContain("Material: Stainless Steel");
    expect(document.querySelector("#buy")).toBe(buy);
    expect(sendMessage).not.toHaveBeenCalled();
    restoreCurrentProduct();
    expect(document.querySelector("main")?.outerHTML).toBe(original);
  } finally {
    restoreCurrentProduct();
    vi.unstubAllGlobals();
  }
});

it("removes the eBay discount and live countdown without hiding the item price, controls or facts", async () => {
  document.body.innerHTML = `<main><div class="x-item-title"><h1>Bottle</h1></div>
    <div id="RightSummaryPanel">
      <div class="x-price-primary">US $113.50</div>
      <div><s>US $227.00</s> <span id="discount">(50% off)</span></div>
      <div id="countdown"><span>Sale ends in:</span><span> 05h 20m 33s</span></div>
      <button id="binBtn_btn_1">Buy It Now</button><button id="atcBtn_btn_1">Add to cart</button>
    </div>
    <div class="d-item-description"><p>Made of steel.</p></div>
  </main>`;
  const original = document.querySelector("main")?.outerHTML;
  try {
    expect(await rebuildCurrentProduct()).toMatchObject({ type: "DEHYPE_REBUILD_CURRENT_PRODUCT_RESULT" });
    expect(document.querySelector("#discount")?.hasAttribute("data-dehype-suppressed")).toBe(true);
    expect(document.querySelector("#countdown")?.hasAttribute("data-dehype-suppressed")).toBe(true);
    for (const selector of [".x-price-primary", "#binBtn_btn_1", "#atcBtn_btn_1", ".d-item-description"]) {
      expect(document.querySelector(selector)?.closest("[data-dehype-suppressed]")).toBeNull();
    }
  } finally {
    restoreCurrentProduct();
  }
  expect(document.querySelector("main")?.outerHTML).toBe(original);
});

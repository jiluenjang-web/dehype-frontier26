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

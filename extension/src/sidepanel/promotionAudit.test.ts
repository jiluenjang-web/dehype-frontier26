import { afterEach, describe, expect, test, vi } from "vitest";
import { TemuProductAdapter } from "../adapters/temuProductAdapter.js";
import {
  AUDIT_AI_REQUEST, AUDIT_REQUEST, auditPromotions, parsePromotionCandidates, readPastedPromotion,
} from "../shared/promotionAudit.js";
import { bindPromotionAudit, samplePromotionPage } from "./promotionAudit.js";

const productUrl = "https://www.temu.com/demo-g-12.html";

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("promotion check", () => {
  test.each([
    ["shipping", "supported", "Free shipping for this item"],
    ["coupon", "conditional", "Coupon valid on selected variants only, orders over $50."],
    ["discount", "insufficient", undefined],
  ])("checks the %s sample against the captured evidence", (sample, status, evidence) => {
    const page = samplePromotionPage(sample);
    expect(auditPromotions(page.lines)).toMatchObject([{ status, evidence: evidence ? [evidence] : [] }]);
  });

  test("excludes hidden text and form contents from the product snapshot", () => {
    const page = new DOMParser().parseFromString(
      '<h1>Bag</h1><div data-testid="coupon-banner" hidden>Hidden coupon</div>' +
      '<form><div data-testid="coupon-banner">Private coupon</div></form>' +
      '<p data-testid="coupon-banner">Use a coupon: help@example.test</p>',
      "text/html",
    );
    const adapter = new TemuProductAdapter();
    expect(adapter.extractPromotionSnapshot(page, productUrl).lines).toEqual([
      { role: "claim", text: "Use a coupon: [email removed]" },
    ]);
    expect(() => adapter.extractPromotionSnapshot(page, "https://example.com/demo-g-12.html")).toThrow();
    const shell = new DOMParser().parseFromString('<title>Temu</title><main></main>', "text/html");
    expect(() => adapter.extractPromotionSnapshot(shell, productUrl)).toThrow("The product details did not load.");
  });

  test("deduplicates the live-style badge and reads the labeled item shipping button", () => {
    const page = new DOMParser().parseFromString(
      '<h1>Travel mug</h1><div id="mainHeader"><button aria-label="Free shipping">Store banner</button></div>' +
      '<span data-testid="discount"><span>61% OFF</span><span aria-hidden="true">61% OFF</span></span>' +
      '<div role="button" aria-label="Free shipping for this item"><span>Shipping details</span></div>' +
      '<div id="goods_price"><span data-testid="original-price">CA$24.02</span><span data-testid="current-price">CA$9.30</span></div>',
      "text/html",
    );
    const snapshot = new TemuProductAdapter().extractPromotionSnapshot(page, productUrl);
    expect(snapshot.lines).toEqual([
      { role: "claim", text: "61% OFF" },
      { role: "claim", text: "Free shipping for this item" },
    ]);
    expect(snapshot.prices).toBeUndefined();
    expect(auditPromotions(snapshot.lines, [], snapshot.prices)).toMatchObject([
      { kind: "discount", status: "insufficient" },
      { kind: "shipping", status: "supported", evidence: ["Free shipping for this item"] },
    ]);
  });

  test("reports the live-style product seller threshold alongside the discount", () => {
    const page = new DOMParser().parseFromString(
      '<h1>Portable vacuum</h1><div id="mainHeader"><button>Free shipping on orders over CA$20 from this seller</button></div>' +
      '<div id="rightContent"><div role="button" data-testid="promotion-banner" aria-label="Free shipping on orders over CA$35 from this seller ">' +
      '<span>Cyber Monday</span><span>Free shipping on orders over CA$35 from this seller</span></div>' +
      '<span data-testid="discount"><span>36% OFF</span><span>36% OFF</span></span></div>',
      "text/html",
    );
    const snapshot = new TemuProductAdapter().extractPromotionSnapshot(page, productUrl);
    expect(snapshot.lines).toEqual([
      { role: "claim", text: "Free shipping on orders over CA$35 from this seller" },
      { role: "claim", text: "36% OFF" },
    ]);
    expect(auditPromotions(snapshot.lines)).toMatchObject([
      { kind: "shipping", status: "conditional", evidence: ["Free shipping on orders over CA$35 from this seller"] },
      { kind: "discount", status: "insufficient" },
    ]);
  });

  test("uses matching SKU-scoped prices, but rejects conflicting copies for the selected SKU", () => {
    const page = new DOMParser().parseFromString(
      '<h1>Travel mug</h1><button data-sku-id="blue" aria-checked="true">Blue</button>' +
      '<div data-sku-id="blue"><span data-testid="original-price">CA$24.02</span><span data-testid="current-price">CA$9.30</span></div>' +
      '<div data-sku-id="red"><span data-testid="current-price">CA$17.00</span></div>' +
      '<span data-testid="discount">61% OFF</span>',
      "text/html",
    );
    const adapter = new TemuProductAdapter();
    const snapshot = adapter.extractPromotionSnapshot(page, productUrl);
    expect(snapshot.prices).toEqual({ reference: "CA$24.02", current: "CA$9.30" });
    expect(auditPromotions(snapshot.lines, [], snapshot.prices)[0]?.status).toBe("supported");
    const conflicting = page.createElement("div");
    conflicting.setAttribute("data-sku-id", "blue");
    conflicting.innerHTML = '<span data-testid="current-price">CA$11.00</span>';
    page.body.append(conflicting);
    expect(adapter.extractPromotionSnapshot(page, productUrl).prices).toBeUndefined();
  });

  test("reads the Temu standard shipping order threshold and distinguishes it from the delivery fee", () => {
    const wording = "Standard: $2.99 or FREE (orders >= $30.00), Fastest delivery in 4 days";
    const page = new DOMParser().parseFromString(
      '<h1>Portable vacuum</h1><main id="rightContent"><span>' + wording + '</span>' +
      '<div data-testid="recommend"><p>Standard: $3.99 or FREE (orders ≥ $99.00)</p></div></main>',
      "text/html",
    );
    const snapshot = new TemuProductAdapter().extractPromotionSnapshot(page, productUrl);
    expect(snapshot.lines).toEqual([{ role: "claim", text: wording }]);
    expect(auditPromotions(snapshot.lines)).toMatchObject([
      { kind: "shipping", status: "conditional", evidence: [wording] },
    ]);
    const modelResponse = (quote: string) => ({ version: 1, claims: [{
      line: 0, kind: "shipping", terms: [{ field: "minimumSpend", quote }],
    }] });
    expect(parsePromotionCandidates(modelResponse("$2.99"), snapshot.lines)).toBeNull();
    expect(parsePromotionCandidates(modelResponse("$30.00"), snapshot.lines)).toMatchObject([
      { terms: [{ field: "minimumSpend", quote: "$30.00" }] },
    ]);
  });

  test("rejects model output with invented source lines or detail-only references", () => {
    const { lines } = samplePromotionPage("shipping");
    expect(parsePromotionCandidates({ version: 1, claims: [{ line: 0, kind: "shipping" }] }, lines)).toBeNull();
    expect(parsePromotionCandidates({ version: 1, claims: [{ line: 99, kind: "coupon" }] }, lines)).toBeNull();
    expect(parsePromotionCandidates({ version: 2, claims: [] }, lines)).toBeNull();
  });

  test("extracts exact AI conditions without treating them as confirmed eligibility", () => {
    const { lines } = samplePromotionPage("nuancedCoupon");
    const response = { version: 1, claims: [{ line: 0, kind: "coupon", terms: [
      { field: "variant", quote: "Brass finish" },
      { field: "minimumSpend", quote: "$80 or more" },
      { field: "customerEligibility", quote: "accounts placing their inaugural order" },
    ] }] };
    expect(auditPromotions(lines)[0]?.status).toBe("insufficient");
    const candidates = parsePromotionCandidates(response, lines);
    expect(candidates?.[0]?.terms).toHaveLength(3);
    expect(auditPromotions(lines, candidates ?? [])[0]).toMatchObject({ status: "conditional", evidence: ["Brass finish", "$80 or more", "accounts placing their inaugural order"] });
    response.claims[0]!.terms[1]!.quote = "$8 or more";
    expect(parsePromotionCandidates(response, lines)).toBeNull();
  });

  test("rejects a savings amount or a clipped threshold as minimum spend", () => {
    const proposal = (quote: string) => ({ version: 1, claims: [
      { line: 0, kind: "coupon", terms: [{ field: "minimumSpend", quote }] },
    ] });
    expect(parsePromotionCandidates(proposal("$10"), readPastedPromotion("Save $10 with this coupon.").lines)).toBeNull();
    expect(parsePromotionCandidates(proposal("$10"), readPastedPromotion("Save $10 on orders over $80.").lines)).toBeNull();
    const { lines } = readPastedPromotion("Coupon for orders over $60.");
    expect(parsePromotionCandidates(proposal("orders over $6"), lines)).toBeNull();
    expect(parsePromotionCandidates(proposal("orders over $60"), lines)).not.toBeNull();
  });

  test("rejects the headline or a generic coupon phrase as a variant", () => {
    const proposal = (quote: string) => ({ version: 1, claims: [
      { line: 0, kind: "coupon", terms: [{ field: "variant", quote }] },
    ] });
    const text = "Save $10 with this coupon.";
    const { lines } = readPastedPromotion(text);
    expect(parsePromotionCandidates(proposal("this coupon"), lines)).toBeNull();
    expect(parsePromotionCandidates(proposal(text), lines)).toBeNull();
  });

  test("corrects a shipping threshold mislabeled as a variant and survives worker validation", () => {
    const { lines } = readPastedPromotion("Offer: free shipping on orders over $35 with Standard Delivery.");
    const quote = "free shipping on orders over $35";
    const candidates = parsePromotionCandidates({ version: 1, claims: [
      { line: 0, kind: "shipping", terms: [{ field: "variant", quote }] },
    ] }, lines);
    expect(candidates?.[0]?.terms).toEqual([{ field: "minimumSpend", quote }]);
    expect(parsePromotionCandidates({ version: 1, claims: candidates }, lines)).toEqual(candidates);
  });

  test("retains a delivery condition with unclear type and does not upgrade the verdict", () => {
    const { lines } = readPastedPromotion("Free shipping with standard delivery.");
    const quote = "standard delivery";
    const claims = parsePromotionCandidates({ version: 1, claims: [
      { line: 0, kind: "shipping", terms: [{ field: "variant", quote }] },
    ] }, lines);
    expect(claims?.[0]?.terms).toEqual([{ field: "unclassified", quote }]);
    expect(auditPromotions(lines, claims ?? [])[0]).toMatchObject({ status: "insufficient", evidence: [quote] });
    expect(parsePromotionCandidates({ version: 1, claims }, lines)).toEqual(claims);
  });

  test("keeps a quantity restriction out of the spend and variant fields", () => {
    const { lines } = readPastedPromotion("Discount when you buy 3 or more pairs of socks.");
    const quote = "3 or more pairs";
    const response = (field: string) => ({ version: 1, claims: [
      { line: 0, kind: "discount", terms: [{ field, quote }] },
    ] });
    expect(parsePromotionCandidates(response("minimumSpend"), lines)).toBeNull();
    expect(parsePromotionCandidates(response("variant"), lines)?.[0]?.terms).toEqual([{ field: "unclassified", quote }]);
  });

  test("calculates displayed discount only from prices attributed to the selected variant", () => {
    const page = samplePromotionPage("verifiedDiscount");
    expect(auditPromotions(page.lines, [], page.prices)[0]).toMatchObject({
      status: "supported",
      reason: expect.stringContaining("52% off"),
    });
    expect(auditPromotions(page.lines, [], { reference: "US$50.00", current: "CA$24.00" })[0]?.status).toBe("insufficient");
    expect(auditPromotions(page.lines, [], { reference: "US$50.00", current: "US$30.00" })[0]?.reason).toContain("40% off");
    const document = new DOMParser().parseFromString(
      '<h1>Travel mug</h1><p data-testid="selected-variant" data-variant-id="blue">Blue</p>' +
      '<div data-variant-id="red"><span data-testid="original-price">US$50</span>' +
      '<span data-testid="current-price">US$24</span></div><span data-testid="discount">52% off</span>',
      "text/html",
    );
    const snapshot = new TemuProductAdapter().extractPromotionSnapshot(document, productUrl);
    expect(snapshot.prices).toBeUndefined();
  });

  test("does not attribute a generic page detail to either of two competing offers", () => {
    const results = auditPromotions([
      { role: "claim", text: "$5 coupon" },
      { role: "claim", text: "$10 coupon" },
      { role: "detail", text: "Coupon valid on selected variants only." },
    ]);
    expect(results.map(({ status }) => status)).toEqual(["insufficient", "insufficient"]);
  });

  test("validates and redacts pasted input without silently dropping part of an offer", () => {
    expect(readPastedPromotion("Coupon details at https://example.test/promo\nEmail coupon@example.test").lines).toEqual([
      { role: "claim", text: "Coupon details at [link removed]" },
      { role: "claim", text: "Email [email removed]" },
    ]);
    expect(() => readPastedPromotion("   ")).toThrow("Paste at least one offer");
    expect(() => readPastedPromotion("x".repeat(221))).toThrow("220 characters");
  });

  test("supports pasted offers without extension or provider access and clears stale results", async () => {
    mountPanel();
    vi.stubGlobal("chrome", undefined);
    bindPromotionAudit();
    const source = document.querySelector<HTMLSelectElement>("#audit-source")!;
    const textarea = document.querySelector<HTMLTextAreaElement>("#audit-paste-text")!;
    source.value = "paste";
    source.dispatchEvent(new Event("change"));
    expect(document.querySelector<HTMLElement>("#audit-paste")?.hidden).toBe(false);
    textarea.value = "Free shipping for this item.";
    document.querySelector<HTMLButtonElement>("#audit-run")?.click();
    await vi.waitFor(() => expect(document.querySelector("#audit-results")?.textContent).toContain("Stated in supplied text"));
    expect(document.querySelector("#audit-results")?.textContent).toContain("checkout terms were not checked");
    textarea.dispatchEvent(new Event("input"));
    expect(document.querySelector("#audit-results")?.textContent).toBe("");
  });

  test("runs the active-page UI without sending offers remotely by default", async () => {
    mountPanel();
    const sendMessage = vi.fn().mockResolvedValue({ type: AUDIT_REQUEST, snapshot: samplePromotionPage("coupon") });
    const sendRemote = vi.fn();
    vi.stubGlobal("chrome", { tabs: { query: vi.fn().mockResolvedValue([{ id: 7 }]), sendMessage }, runtime: { sendMessage: sendRemote } });
    bindPromotionAudit();
    document.querySelector<HTMLButtonElement>("#audit-run")?.click();
    await vi.waitFor(() => expect(document.querySelector("#audit-results")?.textContent).toContain("Conditions apply"));
    expect(sendMessage).toHaveBeenCalledWith(7, { type: AUDIT_REQUEST });
    expect(sendRemote).not.toHaveBeenCalled();
  });

  test("shows a Shopee preview without running AI or making an offer report", async () => {
    mountPanel();
    const snapshot = { product: "環保杯", lines: [], preview: { platform: "shopee" } };
    const sendMessage = vi.fn().mockResolvedValue({ type: AUDIT_REQUEST, snapshot });
    const sendRemote = vi.fn();
    vi.stubGlobal("chrome", {
      tabs: { query: vi.fn().mockResolvedValue([{ id: 7 }]), sendMessage },
      runtime: { sendMessage: sendRemote },
    });
    bindPromotionAudit();
    document.querySelector<HTMLInputElement>("#audit-ai")!.checked = true;
    document.querySelector<HTMLButtonElement>("#audit-run")!.click();
    await vi.waitFor(() => expect(document.querySelector("#audit-status")?.textContent)
      .toContain("蝦皮商品預覽 · 環保杯 · 規格未確認 · 頁面價格未確認"));
    expect(document.querySelector("#audit-results")?.textContent).toBe("");
    expect(document.querySelector<HTMLButtonElement>("#audit-download")?.hidden).toBe(true);
    expect(sendRemote).not.toHaveBeenCalled();
  });

  test("groups Shopee benefits and exports the wording, eligibility and next checks", async () => {
    mountPanel();
    const snapshot = { product: "環保杯", variant: "藍色", lines: [], preview: { platform: "shopee", offers: [
      { kind: "reward", issuer: "unknown", scope: "unknown", evidence: "10% 蝦幣回饋",
        benefit: { unit: "percent", value: 10 }, requirements: ["register"] },
      { kind: "instant-discount", issuer: "seller", scope: "seller", evidence: "賣場優惠券 滿$399 折$30",
        benefit: { unit: "TWD", value: 30 }, minimumTwd: 399, requirements: ["claim", "account"] },
      { kind: "shipping-discount", issuer: "unknown", scope: "order", evidence: "運費抵用券 限店到店",
        requirements: ["shipping-method"] },
    ] } };
    const sendMessage = vi.fn().mockResolvedValue({ type: AUDIT_REQUEST, snapshot });
    vi.stubGlobal("chrome", { tabs: { query: vi.fn().mockResolvedValue([{ id: 7 }]), sendMessage } });
    bindPromotionAudit();
    document.querySelector<HTMLButtonElement>("#audit-run")!.click();
    await vi.waitFor(() => expect(document.querySelectorAll("#audit-results article")).toHaveLength(3));
    const groupHeadings = Array.from(document.querySelectorAll("#audit-results section > h2"), (heading) => heading.textContent);
    expect(groupHeadings).toEqual(["本次商品折抵", "本次運費折抵", "事後回饋"]);
    const [discount, shipping, reward] = document.querySelectorAll("#audit-results article");
    expect(discount?.textContent).toContain("規格適用狀態：資料不足");
    expect(discount?.textContent).toContain("藍色");
    expect(discount?.textContent).toContain("單一賣場適用商品");
    expect(discount?.textContent).toContain("登入後的優惠券詳情");
    expect(shipping?.textContent).toContain("結帳的配送選項");
    expect(reward?.textContent).toContain("登記期限");

    const download = document.querySelector<HTMLButtonElement>("#audit-download")!;
    expect(download.hidden).toBe(false);
    const createObjectURL = vi.fn().mockReturnValue("blob:shopee-report");
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL: vi.fn() }));
    let filename = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      filename = this.download;
    });
    download.click();
    const report = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(createObjectURL.mock.calls[0]![0] as Blob);
    });
    expect(filename).toBe("dehype-shopee-promotion-check.txt");
    expect(report).toContain("所選規格\n藍色");
    expect(report).toContain("低消門檻\nNT$399");
    expect(report).toContain("頁面原文\n賣場優惠券 滿$399 折$30");
    expect(report).toContain("10% 蝦幣回饋");
    expect(report).toContain("事後回饋不計入本次折抵");
    expect(report.indexOf("本次運費折抵")).toBeLessThan(report.indexOf("\n\n事後回饋\n\n"));

    const source = document.querySelector<HTMLSelectElement>("#audit-source")!;
    source.value = "shipping";
    source.dispatchEvent(new Event("change"));
    expect(download.hidden).toBe(true);
    expect(document.querySelector("#audit-results")?.textContent).toBe("");
  });

  test.each([
    ["shopee", "賣場優惠券 滿$500折$50", "本次商品折抵"],
    ["momo", "滿$500登記送30mo幣 排除特價商品 不可與其他優惠併用", "30 mo幣"],
    ["pchome", "指定信用卡單筆滿$999登錄送100P幣", "100 P幣"],
  ])("reads pasted %s conditions without contacting the active tab or AI", (platform, wording, expected) => {
    mountPanel();
    const sendMessage = vi.fn();
    vi.stubGlobal("chrome", { tabs: { sendMessage }, runtime: { sendMessage } });
    bindPromotionAudit();
    const source = document.querySelector<HTMLSelectElement>("#audit-source")!;
    source.value = `paste-${platform}`;
    source.dispatchEvent(new Event("change"));
    expect(document.querySelector<HTMLElement>("#audit-paste")?.hidden).toBe(false);
    expect(document.querySelector<HTMLInputElement>("#audit-ai")?.disabled).toBe(true);
    document.querySelector<HTMLTextAreaElement>("#audit-paste-text")!.value = wording;
    document.querySelector<HTMLButtonElement>("#audit-run")!.click();
    const results = document.querySelector("#audit-results")?.textContent;
    expect(results).toContain(expected);
    expect(results).toContain("貼上條款原文");
    expect(results).toContain("資料不足");
    expect(document.querySelector("#audit-status")?.textContent).toContain("商品與規格未核對");
    expect(document.querySelector<HTMLButtonElement>("#audit-download")?.hidden).toBe(false);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  test("reports a live item-specific coupon exclusion without applying it to pasted text", async () => {
    mountPanel();
    const evidence = "特惠商品，不適用折價券";
    const snapshot = { product: "寵物餐盒", lines: [], preview: { platform: "momo", offers: [
      { kind: "instant-discount", issuer: "unknown", scope: "item", evidence, itemExcluded: true, requirements: ["excluded-items"] },
    ] } };
    vi.stubGlobal("chrome", { tabs: {
      query: vi.fn().mockResolvedValue([{ id: 7 }]),
      sendMessage: vi.fn().mockResolvedValue({ type: AUDIT_REQUEST, snapshot }),
    } });
    bindPromotionAudit();
    const run = document.querySelector<HTMLButtonElement>("#audit-run")!;
    run.click();
    await vi.waitFor(() => expect(document.querySelector(".audit-verdict")?.textContent).toContain("不符合條件"));
    const source = document.querySelector<HTMLSelectElement>("#audit-source")!;
    source.value = "paste-momo";
    source.dispatchEvent(new Event("change"));
    document.querySelector<HTMLTextAreaElement>("#audit-paste-text")!.value = evidence;
    run.click();
    expect(document.querySelector(".audit-verdict")?.textContent).toContain("資料不足");
  });

  test("compares and exports the public shipping wording after a validated provider response", async () => {
    mountPanel();
    const wording = "Standard: $2.99 or FREE (orders >= $30.00), Fastest delivery in 4 days";
    const snapshot = { product: "Portable vacuum", lines: [{ role: "claim", text: wording }] };
    const sendRemote = vi.fn().mockResolvedValue({ version: 1, claims: [
      { line: 0, kind: "shipping", terms: [{ field: "minimumSpend", quote: "$30.00" }] },
    ] });
    vi.stubGlobal("chrome", {
      tabs: { query: vi.fn().mockResolvedValue([{ id: 7 }]),
        sendMessage: vi.fn().mockResolvedValue({ type: AUDIT_REQUEST, snapshot }) },
      runtime: { sendMessage: sendRemote },
    });
    bindPromotionAudit();
    document.querySelector<HTMLInputElement>("#audit-ai")!.checked = true;
    document.querySelector<HTMLButtonElement>("#audit-run")!.click();
    await vi.waitFor(() => expect(document.querySelector(".audit-comparison")?.textContent).toBe(
      "Local: Conditions apply · AI-assisted: Conditions apply",
    ));
    expect(sendRemote).toHaveBeenCalledWith({
      type: AUDIT_AI_REQUEST, consent: true, lines: snapshot.lines,
    });
    const createObjectURL = vi.fn().mockReturnValue("blob:report");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    document.querySelector<HTMLButtonElement>("#audit-download")!.click();
    const report = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(createObjectURL.mock.calls[0]![0] as Blob);
    });
    expect(report).toContain("AI-assisted offer analysis");
    expect(report).toContain("Local: Conditions apply · AI-assisted: Conditions apply");
    expect(report).toContain("Minimum spend\n$30.00");
    expect(report).toContain(wording);
  });

  test("compares the offline example with local rules and resets export on source change", async () => {
    mountPanel();
    const sendMessage = vi.fn();
    vi.stubGlobal("chrome", { runtime: { sendMessage } });
    bindPromotionAudit();
    const source = document.querySelector<HTMLSelectElement>("#audit-source")!;
    const example = document.querySelector<HTMLInputElement>("#audit-example")!;
    const download = document.querySelector<HTMLButtonElement>("#audit-download")!;
    source.value = "nuancedCoupon";
    source.dispatchEvent(new Event("change"));
    example.checked = true;
    example.dispatchEvent(new Event("change"));
    document.querySelector<HTMLButtonElement>("#audit-run")!.click();
    expect(document.querySelector("#audit-status")?.textContent).toContain("simulated, offline");
    expect(document.querySelector(".audit-comparison")?.textContent).toBe(
      "Local: Insufficient evidence · Example-assisted: Conditions apply",
    );
    expect(document.querySelector("#audit-results")?.textContent).toContain("$80 or more");
    expect(sendMessage).not.toHaveBeenCalled();
    expect(download.hidden).toBe(false);
    vi.useFakeTimers();
    const createObjectURL = vi.fn().mockReturnValue("blob:report");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
    let filename = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      filename = this.download;
    });
    download.click();
    expect(filename).toBe("dehype-promotion-check.txt");
    const report = createObjectURL.mock.calls[0]?.[0] as Blob;
    expect(report.type).toBe("text/plain;charset=utf-8");
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:report");
    source.value = "shipping";
    source.dispatchEvent(new Event("change"));
    expect(download.hidden).toBe(true);
    expect(example.checked).toBe(false);
    expect(document.querySelector("#audit-results")?.textContent).toBe("");
  });

  test("renders evidence-specific next steps and shows uncertain quotes without a guessed label", async () => {
    mountPanel();
    const snapshot = readPastedPromotion("Free shipping on orders over CA$35 from this seller.\n36% OFF");
    const sendMessage = vi.fn().mockResolvedValue({ type: AUDIT_REQUEST, snapshot });
    const sendRemote = vi.fn().mockResolvedValue({ version: 1, claims: [
      { line: 0, kind: "shipping", terms: [{ field: "unclassified", quote: "from this seller" }] },
    ] });
    vi.stubGlobal("chrome", { tabs: { query: vi.fn().mockResolvedValue([{ id: 7 }]), sendMessage }, runtime: { sendMessage: sendRemote } });
    bindPromotionAudit();
    document.querySelector<HTMLInputElement>("#audit-ai")!.checked = true;
    document.querySelector<HTMLButtonElement>("#audit-run")?.click();
    await vi.waitFor(() => expect(document.querySelectorAll(".audit-next")).toHaveLength(2));
    expect(document.querySelector(".audit-terms dt")?.textContent).toBe("Condition type unclear");
    const checks = [...document.querySelectorAll(".audit-next p")].map((node) => node.textContent);
    expect(checks[0]).toContain("this seller’s items");
    expect(checks[1]).toContain("same selected option");
  });

  test("falls back to local evidence when the provider fails and keeps detail text on-device", async () => {
    mountPanel();
    const sendMessage = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("chrome", { runtime: { sendMessage } });
    const source = document.querySelector<HTMLSelectElement>("#audit-source")!;
    const consent = document.querySelector<HTMLInputElement>("#audit-ai")!;
    source.value = "shipping";
    consent.checked = true;
    bindPromotionAudit();
    document.querySelector<HTMLButtonElement>("#audit-run")?.click();
    await vi.waitFor(() => expect(document.querySelector("#audit-status")?.textContent).toContain("AI unavailable"));
    expect(document.querySelector("#audit-results")?.textContent).toContain("Supported by page");
    expect(sendMessage).toHaveBeenCalledWith({
      type: AUDIT_AI_REQUEST, consent: true, lines: [
        { role: "detail", text: "[local only]" }, { role: "claim", text: "Free shipping" },
      ],
    });
    expect(consent.checked).toBe(false);
  });
});

function mountPanel(): void {
  document.body.innerHTML = '<select id="audit-source"><option value="live">Live</option>' +
    '<option value="shipping">Shipping</option><option value="paste">Paste</option>' +
    '<option value="paste-shopee">Shopee</option><option value="paste-momo">momo</option>' +
    '<option value="paste-pchome">PChome</option>' +
    '<option value="nuancedCoupon">Coupon eligibility wording</option></select><input type="checkbox" id="audit-ai">' +
    '<label id="audit-example-controls" hidden><input type="checkbox" id="audit-example"></label>' +
    '<div id="audit-paste" hidden><textarea id="audit-paste-text"></textarea></div>' +
    '<button id="audit-run">Run</button><div id="audit-status"></div><div id="audit-results"></div>' +
    '<button id="audit-download" hidden>Download</button>';
}

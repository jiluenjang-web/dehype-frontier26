import { afterEach, describe, expect, test, vi } from "vitest";
import { TemuProductAdapter } from "../adapters/temuProductAdapter.js";
import {
  AUDIT_AI_REQUEST, AUDIT_REQUEST, auditPromotions, parsePromotionCandidates,
} from "../shared/promotionAudit.js";
import { bindPromotionAudit, samplePromotionPage } from "./promotionAudit.js";

const productUrl = "https://www.temu.com/demo-g-12.html";

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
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
  });

  test("rejects model output with invented source lines or detail-only references", () => {
    const { lines } = samplePromotionPage("shipping");
    expect(parsePromotionCandidates({ version: 1, claims: [{ line: 0, kind: "shipping" }] }, lines)).toBeNull();
    expect(parsePromotionCandidates({ version: 1, claims: [{ line: 99, kind: "coupon" }] }, lines)).toBeNull();
    expect(parsePromotionCandidates({ version: 2, claims: [] }, lines)).toBeNull();
  });

  test("does not attribute a generic page detail to either of two competing offers", () => {
    const results = auditPromotions([
      { role: "claim", text: "$5 coupon" },
      { role: "claim", text: "$10 coupon" },
      { role: "detail", text: "Coupon valid on selected variants only." },
    ]);
    expect(results.map(({ status }) => status)).toEqual(["insufficient", "insufficient"]);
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
    '<option value="shipping">Shipping</option></select><input type="checkbox" id="audit-ai">' +
    '<button id="audit-run">Run</button><div id="audit-status"></div><div id="audit-results"></div>';
}

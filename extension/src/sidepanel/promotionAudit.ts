import { TemuProductAdapter } from "../adapters/temuProductAdapter.js";
import { parseTaiwanOffer } from "../adapters/taiwanOfferWording";
import { isTaiwanRetailer, MAX_STRUCTURED_OFFERS, taiwanRetailers, type TaiwanRetailer } from "../shared/structuredOffers";
import { renderTaiwanResults, taiwanReportNote } from "./taiwanPromotionResults";
import {
  AUDIT_AI_REQUEST, AUDIT_REQUEST, COUPON_REVIEWER_SAMPLE, auditPromotions, isAuditSnapshot,
  parsePromotionCandidates, readPastedPromotion, type AuditResult, type AuditSnapshot, type AuditStatus,
} from "../shared/promotionAudit.js";

const samplePages: Record<string, string> = {
  shipping: '<h1>Canvas tote</h1><p data-testid="free-shipping-banner">Free shipping</p><p data-testid="shipping-details">Free shipping for this item</p>',
  coupon: '<h1>Desk lamp</h1><p data-testid="selected-variant">Standard</p><p data-testid="coupon-banner">Save $10 with a coupon</p><p data-testid="coupon-terms">Coupon valid on selected variants only, orders over $50.</p>',
  discount: '<h1>Travel mug</h1><p data-testid="selected-variant">Blue · 350 mL</p><p data-testid="discount">52% off today</p>',
  verifiedDiscount: '<h1>Travel mug</h1><p data-testid="selected-variant" data-variant-id="blue">Blue · 350 mL</p><div data-variant-id="blue"><span data-testid="original-price">US$50.00</span> <span data-testid="current-price">US$24.00</span></div><p data-testid="discount">52% off today</p>',
  nuancedCoupon: `<h1>Desk lamp</h1><p data-testid="selected-variant">Brass finish</p><p data-testid="coupon-banner">${COUPON_REVIEWER_SAMPLE}</p>`,
};

const termLabels = {
  variant: "Eligible variant",
  minimumSpend: "Minimum spend",
  customerEligibility: "Customer eligibility",
  unclassified: "Condition type unclear",
};

const statusLabels: Record<AuditStatus, string> = {
  supported: "Supported by page",
  conditional: "Conditions apply",
  insufficient: "Insufficient evidence",
};

const exampleResponse = {
  version: 1,
  claims: [{ line: 0, kind: "coupon", terms: [
    { field: "variant", quote: "Brass finish" },
    { field: "minimumSpend", quote: "$80 or more" },
    { field: "customerEligibility", quote: "accounts placing their inaugural order" },
  ] }],
};

export function samplePromotionPage(name: string): AuditSnapshot {
  const html = Object.hasOwn(samplePages, name) ? samplePages[name] : undefined;
  if (!html) throw new Error("Choose a sample page.");
  return new TemuProductAdapter().extractPromotionSnapshot(
    new DOMParser().parseFromString(html, "text/html"),
    "https://www.temu.com/sample-g-1.html",
  );
}

type ReviewerComparison = {
  method: string;
  label: string;
  pending: string;
  load: () => Promise<unknown>;
};

export function bindPromotionAudit(reviewerComparison?: ReviewerComparison): void {
  const button = document.querySelector<HTMLButtonElement>("#audit-run");
  const source = document.querySelector<HTMLSelectElement>("#audit-source");
  const ai = document.querySelector<HTMLInputElement>("#audit-ai");
  const status = document.querySelector("#audit-status");
  const results = document.querySelector("#audit-results");
  const pasted = document.querySelector<HTMLTextAreaElement>("#audit-paste-text");
  const pasteControls = document.querySelector<HTMLElement>("#audit-paste");
  const example = document.querySelector<HTMLInputElement>("#audit-example");
  const exampleControls = document.querySelector<HTMLElement>("#audit-example-controls");
  const download = document.querySelector<HTMLButtonElement>("#audit-download");
  if (!button || !source || !ai || !status || !results) return;
  let reportPlatform: TaiwanRetailer | undefined;

  const clearResults = () => {
    reportPlatform = undefined;
    status.textContent = "";
    results.replaceChildren();
    if (download) {
      download.hidden = true;
      download.textContent = "Download report (.txt)";
    }
  };
  download?.addEventListener("click", () => {
    if (download.hidden) return;
    const headers = reportPlatform ? [`Dehype · ${taiwanRetailers[reportPlatform]}優惠檢查`, status.textContent]
      : ["Dehype · Promotion check", status.textContent, "Checkout eligibility and historical prices are outside this check."];
    const report = [...headers,
      ...Array.from(results.children, (entry) => reportPlatform
        ? Array.from(entry.children, (child) => child.matches("article") ? reportCardText(child) : child.textContent).join("\n\n")
        : reportCardText(entry)),
    ].join("\n\n");
    const url = URL.createObjectURL(new Blob([report], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = reportPlatform ? `dehype-${reportPlatform}-promotion-check.txt` : "dehype-promotion-check.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  source.addEventListener("change", () => {
    if (pasteControls) pasteControls.hidden = source.value !== "paste" && !pastedRetailer(source.value);
    if (exampleControls) exampleControls.hidden = source.value !== "nuancedCoupon";
    if (example) example.checked = false;
    ai.checked = false;
    ai.disabled = Boolean(pastedRetailer(source.value));
    clearResults();
  });
  example?.addEventListener("change", () => {
    ai.disabled = example.checked;
    if (example.checked) ai.checked = false;
    clearResults();
  });
  pasted?.addEventListener("input", clearResults);
  button.addEventListener("click", async () => {
    button.disabled = source.disabled = ai.disabled = true;
    if (example) example.disabled = true;
    if (pasted) pasted.disabled = true;
    clearResults();
    status.textContent = "Reading promotion wording…";
    const useAi = ai.checked;
    ai.checked = false;
    try {
      const mode = source.value;
      const pastedPlatform = pastedRetailer(mode);
      const useExample = mode === "nuancedCoupon" && example?.checked === true;
      if (useExample && reviewerComparison) status.textContent = reviewerComparison.pending;
      const sample = mode !== "live" && mode !== "paste" && !pastedPlatform;
      const snapshot = mode === "live" ? await readActivePromotionPage()
        : pastedPlatform ? readPastedTaiwanOffers(pasted?.value ?? "", pastedPlatform)
        : mode === "paste" ? readPastedPromotion(pasted?.value ?? "") : samplePromotionPage(mode);
      if (snapshot.preview) {
        const platform = snapshot.preview.platform;
        const retailer = taiwanRetailers[platform];
        const variant = snapshot.variant ?? "規格未確認";
        const price = snapshot.preview.price ? `頁面顯示價 ${snapshot.preview.price}` : "頁面價格未確認";
        const offers = snapshot.preview.offers ?? [];
        const summary = offers.length ? `讀到 ${offers.length} 筆優惠。${taiwanReportNote}`
          : pastedPlatform ? "貼上的文字未辨識出優惠。請把優惠名稱和條款放在同一行。"
          : "商品頁未讀到可整理的優惠。請在活動頁開啟使用規則，並在側欄選擇貼上該平台條款。";
        const context = pastedPlatform ? `${retailer} · 手動貼上條款 · 商品與規格未核對`
          : `${retailer}商品預覽 · ${snapshot.product} · ${variant} · ${price}`;
        status.textContent = `${context}。 ${summary}`;
        results.append(...renderTaiwanResults(offers, platform, snapshot.variant, Boolean(pastedPlatform)));
        reportPlatform = offers.length ? platform : undefined;
        if (download && reportPlatform) {
          download.hidden = false;
          download.textContent = `下載${retailer}優惠報告 (.txt)`;
        }
        return;
      }
      const hasClaims = snapshot.lines.some((row) => row.role === "claim");
      const classifications = useExample ? parsePromotionCandidates(
        reviewerComparison ? await reviewerComparison.load().catch(() => null) : exampleResponse,
        snapshot.lines,
      )
        : useAi && hasClaims ? await classify(snapshot) : null;
      const findings = auditPromotions(snapshot.lines, classifications ?? [], snapshot.prices);
      const localFindings = classifications ? auditPromotions(snapshot.lines, [], snapshot.prices) : null;
      const context = [sample ? "Sample page" : null, snapshot.product, snapshot.variant].filter(Boolean).join(" · ");
      const method = useExample && reviewerComparison
        ? classifications ? reviewerComparison.method : "Qwen output unavailable or rejected. Checked with local rules"
        : useExample ? "Example AI response (simulated, offline)"
        : classifications ? "AI-assisted offer analysis" : useAi && hasClaims
        ? "AI unavailable. Checked with local rules" : "Checked with local rules";
      status.textContent = `${context}. ${method}. ${findings.length ? "" : "No supported offer wording was found on this page."}`.trim();
      for (const finding of findings) {
        const local = localFindings?.find(({ line, kind }) => line === finding.line && kind === finding.kind);
        const comparison = localFindings
          ? `Local: ${local ? verdictLabel(local, mode === "paste") : "Offer not identified"} · ${useExample ? reviewerComparison?.label ?? "Example-assisted" : "AI-assisted"}: ${verdictLabel(finding, mode === "paste")}`
          : undefined;
        results.append(renderResult(snapshot, finding, mode === "paste", comparison));
      }
      if (download) download.hidden = findings.length === 0;
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Try checking the product page again.";
    } finally {
      button.disabled = source.disabled = false;
      ai.disabled = Boolean(pastedRetailer(source.value)) || (source.value === "nuancedCoupon" && example?.checked === true);
      if (example) example.disabled = false;
      if (pasted) pasted.disabled = false;
    }
  });
}

function pastedRetailer(mode: string): TaiwanRetailer | undefined {
  const retailer = mode.startsWith("paste-") ? mode.slice(6) : undefined;
  return isTaiwanRetailer(retailer) ? retailer : undefined;
}

function readPastedTaiwanOffers(text: string, platform: TaiwanRetailer): AuditSnapshot {
  const { lines } = readPastedPromotion(text);
  if (lines.length > MAX_STRUCTURED_OFFERS) throw new Error(`一次最多可貼上 ${MAX_STRUCTURED_OFFERS} 行優惠條款。`);
  const unique = new Set(lines.map(({ text: wording }) => wording));
  const offers = Array.from(unique).flatMap((wording) => {
    const offer = parseTaiwanOffer(wording, platform);
    return offer ? [offer] : [];
  });
  return { product: "貼上條款", lines: [], preview: { platform, offers } };
}

function reportCardText(card: Element): string {
  return Array.from(card.querySelectorAll("p, h2, h3, dt, dd, li"), (node) => node.textContent).join("\n");
}

async function classify(snapshot: AuditSnapshot) {
  try {
    const lines = snapshot.lines.map((row) => row.role === "claim" ? row : { ...row, text: "[local only]" });
    const response: unknown = await chrome.runtime.sendMessage({ type: AUDIT_AI_REQUEST, consent: true, lines });
    return parsePromotionCandidates(response, snapshot.lines);
  } catch {
    return null;
  }
}

async function readActivePromotionPage(): Promise<AuditSnapshot> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) throw new Error("請開啟支援的商品頁，或在側欄選擇貼上條款。");
  let response: unknown;
  try {
    response = await chrome.tabs.sendMessage(tab.id, { type: AUDIT_REQUEST });
  } catch {
    throw new Error("請開啟 Temu、蝦皮、momo 或 PChome 24h 商品頁並重新整理，也可直接貼上活動條款。");
  }
  if (typeof response === "object" && response !== null && "type" in response && response.type === AUDIT_REQUEST) {
    if ("snapshot" in response && isAuditSnapshot(response.snapshot)) return response.snapshot;
    if ("message" in response && typeof response.message === "string") throw new Error(response.message);
  }
  throw new Error("The page did not return a promotion snapshot.");
}

function verdictLabel(finding: AuditResult, pasted: boolean): string {
  return pasted && finding.status === "supported" ? "Stated in supplied text" : statusLabels[finding.status];
}

function renderResult(snapshot: AuditSnapshot, finding: AuditResult, pasted: boolean, comparison?: string): HTMLElement {
  const card = document.createElement("article");
  card.className = "content-panel audit-card";
  const label = document.createElement("p");
  label.className = "audit-verdict";
  label.dataset.status = finding.status;
  label.textContent = verdictLabel(finding, pasted);
  const heading = document.createElement("h2");
  heading.textContent = snapshot.lines[finding.line]?.text ?? "";
  const reason = document.createElement("p");
  reason.textContent = pasted && finding.status === "supported"
    ? "The supplied text states this offer. Product and checkout terms were not checked." : finding.reason;
  card.append(label, heading, reason);
  if (comparison) {
    const summary = document.createElement("p");
    summary.className = "audit-comparison";
    summary.textContent = comparison;
    card.append(summary);
  }
  if (finding.terms?.length) {
    const terms = document.createElement("dl");
    terms.className = "audit-terms";
    for (const { field, quote } of finding.terms) {
      const term = document.createElement("dt");
      term.textContent = termLabels[field];
      const definition = document.createElement("dd");
      definition.textContent = quote;
      terms.append(term, definition);
    }
    card.append(terms);
  }
  if (finding.evidence.length) {
    const caption = document.createElement("h3");
    caption.textContent = pasted ? "Supplied wording" : "Page evidence";
    const evidence = document.createElement("ul");
    for (const quote of finding.evidence) {
      const item = document.createElement("li");
      item.textContent = quote;
      evidence.append(item);
    }
    card.append(caption, evidence);
  }
  const next = document.createElement("div");
  next.className = "audit-next";
  const nextLabel = document.createElement("h3");
  nextLabel.textContent = "What to check next";
  const nextStep = document.createElement("p");
  nextStep.textContent = nextCheck(finding);
  next.append(nextLabel, nextStep);
  card.append(next);
  return card;
}

function nextCheck(finding: AuditResult): string {
  if (finding.kind === "shipping") {
    const sameSeller = /\b(?:from|by) (?:this|the same) seller\b|同一[個个]?賣家|同一[個个]?卖家/i;
    if (finding.evidence.some((quote) => sameSeller.test(quote))) {
      return "Use only this seller’s items when checking any order minimum, then confirm the shipping fee for your destination.";
    }
    if (finding.terms?.some(({ field }) => field === "minimumSpend")) {
      return "Compare your eligible order subtotal with the quoted minimum and check the shipping fee for your destination.";
    }
    return "Check the shipping fee for your destination and read the offer for any subtotal, delivery method, or seller limits.";
  }
  if (finding.kind === "coupon") {
    return "Open the full coupon terms and check whether your selected option, account, and eligible subtotal qualify.";
  }
  if (finding.status === "conditional") {
    return "Check that the discount applies to your selected option and account, then compare the final price.";
  }
  return finding.status === "supported"
    ? "Check the final price for your selected option. Look up price history if you want to compare past prices."
    : "Check that the reference and current prices are for the same selected option and use the same currency.";
}

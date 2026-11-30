import { TemuProductAdapter } from "../adapters/temuProductAdapter.js";
import {
  AUDIT_AI_REQUEST, AUDIT_REQUEST, auditPromotions, isAuditSnapshot,
  parsePromotionCandidates, readPastedPromotion, type AuditResult, type AuditSnapshot, type AuditStatus,
} from "../shared/promotionAudit.js";

const samplePages: Record<string, string> = {
  shipping: '<h1>Canvas tote</h1><p data-testid="free-shipping-banner">Free shipping</p><p data-testid="shipping-details">Free shipping for this item</p>',
  coupon: '<h1>Desk lamp</h1><p data-testid="selected-variant">Standard</p><p data-testid="coupon-banner">Save $10 with a coupon</p><p data-testid="coupon-terms">Coupon valid on selected variants only, orders over $50.</p>',
  discount: '<h1>Travel mug</h1><p data-testid="selected-variant">Blue · 350 mL</p><p data-testid="discount">52% off today</p>',
  verifiedDiscount: '<h1>Travel mug</h1><p data-testid="selected-variant" data-variant-id="blue">Blue · 350 mL</p><div data-variant-id="blue"><span data-testid="original-price">US$50.00</span> <span data-testid="current-price">US$24.00</span></div><p data-testid="discount">52% off today</p>',
  nuancedCoupon: '<h1>Desk lamp</h1><p data-testid="selected-variant">Brass finish</p><p data-testid="coupon-banner">Redeem the coupon with the Brass finish, on baskets totaling $80 or more, for accounts placing their inaugural order.</p>',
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

export function samplePromotionPage(name: string): AuditSnapshot {
  const html = Object.hasOwn(samplePages, name) ? samplePages[name] : undefined;
  if (!html) throw new Error("Choose a sample page.");
  return new TemuProductAdapter().extractPromotionSnapshot(
    new DOMParser().parseFromString(html, "text/html"),
    "https://www.temu.com/sample-g-1.html",
  );
}

export function bindPromotionAudit(): void {
  const button = document.querySelector<HTMLButtonElement>("#audit-run");
  const source = document.querySelector<HTMLSelectElement>("#audit-source");
  const ai = document.querySelector<HTMLInputElement>("#audit-ai");
  const status = document.querySelector("#audit-status");
  const results = document.querySelector("#audit-results");
  const pasted = document.querySelector<HTMLTextAreaElement>("#audit-paste-text");
  const pasteControls = document.querySelector<HTMLElement>("#audit-paste");
  if (!button || !source || !ai || !status || !results) return;

  const clearResults = () => {
    status.textContent = "";
    results.replaceChildren();
  };
  source.addEventListener("change", () => {
    if (pasteControls) pasteControls.hidden = source.value !== "paste";
    clearResults();
  });
  pasted?.addEventListener("input", clearResults);
  button.addEventListener("click", async () => {
    button.disabled = source.disabled = ai.disabled = true;
    if (pasted) pasted.disabled = true;
    results.replaceChildren();
    status.textContent = "Reading promotion wording…";
    const useAi = ai.checked;
    ai.checked = false;
    try {
      const mode = source.value;
      const sample = mode !== "live" && mode !== "paste";
      const snapshot = mode === "live" ? await readActivePromotionPage()
        : mode === "paste" ? readPastedPromotion(pasted?.value ?? "") : samplePromotionPage(mode);
      const hasClaims = snapshot.lines.some((row) => row.role === "claim");
      const classifications = useAi && hasClaims ? await classify(snapshot) : null;
      const findings = auditPromotions(snapshot.lines, classifications ?? [], snapshot.prices);
      const context = [sample ? "Sample page" : null, snapshot.product, snapshot.variant].filter(Boolean).join(" · ");
      const method = classifications ? "AI-assisted offer analysis" : useAi && hasClaims
        ? "AI unavailable. Checked with local rules" : "Checked with local rules";
      status.textContent = `${context}. ${method}. ${findings.length ? "" : "No supported offer wording was found on this page."}`.trim();
      for (const finding of findings) results.append(renderResult(snapshot, finding, mode === "paste"));
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Try checking the product page again.";
    } finally {
      button.disabled = source.disabled = ai.disabled = false;
      if (pasted) pasted.disabled = false;
    }
  });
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
  if (tab?.id === undefined) throw new Error("Open a Temu product page or select a sample.");
  let response: unknown;
  try {
    response = await chrome.tabs.sendMessage(tab.id, { type: AUDIT_REQUEST });
  } catch {
    throw new Error("Open a Temu product page or refresh it after installing Dehype.");
  }
  if (typeof response === "object" && response !== null && "type" in response && response.type === AUDIT_REQUEST) {
    if ("snapshot" in response && isAuditSnapshot(response.snapshot)) return response.snapshot;
    if ("message" in response && typeof response.message === "string") throw new Error(response.message);
  }
  throw new Error("The page did not return a promotion snapshot.");
}

function renderResult(snapshot: AuditSnapshot, finding: AuditResult, pasted: boolean): HTMLElement {
  const card = document.createElement("article");
  card.className = "content-panel audit-card";
  const label = document.createElement("p");
  label.className = "audit-verdict";
  label.dataset.status = finding.status;
  label.textContent = pasted && finding.status === "supported" ? "Stated in supplied text" : statusLabels[finding.status];
  const heading = document.createElement("h2");
  heading.textContent = snapshot.lines[finding.line]?.text ?? "";
  const reason = document.createElement("p");
  reason.textContent = pasted && finding.status === "supported"
    ? "The supplied text states this offer. Product and checkout terms were not checked." : finding.reason;
  card.append(label, heading, reason);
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

import { evaluateOffer, taiwanRetailers, type OfferVerdict, type StructuredOffer, type TaiwanRetailer } from "../shared/structuredOffers";

const groups: [StructuredOffer["kind"], string][] = [
  ["instant-discount", "本次商品折抵"],
  ["shipping-discount", "本次運費折抵"],
  ["reward", "事後回饋"],
];

const issuerLabels: Record<StructuredOffer["issuer"], string> = {
  seller: "賣場", platform: "平台", unknown: "待確認",
};
const scopeLabels: Record<StructuredOffer["scope"], string> = {
  item: "單品", seller: "單一賣場", order: "整筆訂單", unknown: "待確認",
};
const requirementChecks: Record<StructuredOffer["requirements"][number], string> = {
  claim: "到「我的優惠券」確認已領券，並在結帳時確認可選用。",
  register: "到活動頁確認是否需要登記、登記期限及是否有名額。",
  "shipping-method": "在結帳的配送選項確認所選物流符合條款。",
  "selected-items": "在優惠的使用規則核對目前所選規格與商品是否適用。",
  account: "在登入後的優惠券詳情確認帳號資格，例如新客或會員限制。",
  "payment-method": "在結帳的付款選項核對指定付款方式。",
  "excluded-items": "在優惠條款的排除清單核對目前商品或規格。",
  "no-stacking": "在結帳明細確認此優惠與其他折扣能否併用。",
  quota: "在活動頁確認是否還有名額。",
  app: "在平台 App 核對活動是否限 App 下單。",
  lottery: "到活動頁確認抽獎資格及公布日期。登記後仍須等抽獎結果。",
  cumulative: "在活動頁確認累計期間與計算方式，再核對期間內符合條件的消費。",
};
const verdictLabels: Record<OfferVerdict, { text: string; style: string }> = {
  eligible: { text: "符合條件", style: "supported" },
  ineligible: { text: "不符合條件", style: "conditional" },
  unknown: { text: "資料不足", style: "insufficient" },
};

export const taiwanReportNote = "實際折抵以結帳明細為準，事後回饋不計入本次折抵。";

function nextChecks(offer: StructuredOffer, platform: TaiwanRetailer, pasted: boolean): string[] {
  const checks = offer.requirements.map((requirement) => requirementChecks[requirement]);
  if (platform === "shopee" && !pasted && offer.issuer === "seller" && offer.minimumTwd === undefined) {
    checks.unshift("點蝦皮商品頁的賣場券金額展開券表，保持券表開啟，再按一次 Check promotion 讀取低消。");
  }
  if (!offer.requirements.includes("selected-items")) {
    checks.unshift("在優惠的使用規則或結帳頁確認優惠適用於目前所選規格。");
  }
  if (offer.minimumTwd !== undefined && offer.minimumTwd > 0) {
    const amount = `NT$${offer.minimumTwd}`;
    if (offer.requirements.includes("cumulative")) {
      checks.push(`在活動明細核對累計有效消費是否達 ${amount}。`);
    } else {
      const scope = offer.scope === "unknown" ? "先在使用規則確認門檻按單品、賣場或整筆訂單計算，再"
        : `依${scopeLabels[offer.scope]}適用商品的金額，`;
      checks.push(`${scope}在購物車或結帳頁核對是否達 ${amount}。`);
    }
  }
  if (offer.expiresText) {
    checks.push("在優惠詳情確認完整使用期間和截止時間。");
  }
  if (offer.kind === "shipping-discount" && !offer.requirements.includes("shipping-method")) {
    checks.push("在結帳的配送選項確認配送方式及實際折抵的運費。");
  }
  if (offer.kind === "reward") {
    checks.push("在活動頁確認回饋發放時間和點數效期。");
  }
  return checks;
}

function formatOfferValue(benefit: NonNullable<StructuredOffer["benefit"]>, pointLabel: string): string {
  if (benefit.unit === "full-shipping") return "免運";
  if (benefit.unit === "percent") return `${benefit.value}%`;
  return benefit.unit === "TWD" ? `NT$${benefit.value}` : `${benefit.value} ${pointLabel}`;
}

function renderOffer(offer: StructuredOffer, platform: TaiwanRetailer, variant: string | undefined, pasted: boolean): HTMLElement {
  const card = document.createElement("article");
  card.className = "content-panel audit-card";
  const verdict = verdictLabels[evaluateOffer(offer, { observedProduct: !pasted })];
  const label = document.createElement("p");
  label.className = "audit-verdict";
  label.dataset.status = verdict.style;
  label.textContent = `規格適用狀態：${verdict.text}`;

  const facts = document.createElement("dl");
  facts.className = "audit-terms";
  const pointLabel = offer.pointLabel ?? (platform === "shopee" ? "蝦幣" : platform === "pchome" ? "P幣" : "點數");
  const rows: [string, string][] = [
    ["所選規格", variant ?? "頁面未確認"],
    ["標示優惠", offer.benefit ? formatOfferValue(offer.benefit, pointLabel) : "金額或比例未確認"],
    ["發行方", offer.issuer === "platform" ? taiwanRetailers[platform] : issuerLabels[offer.issuer]],
    ["適用範圍", scopeLabels[offer.scope]],
  ];
  if (offer.minimumTwd !== undefined) rows.push(["低消門檻", `NT$${offer.minimumTwd}`]);
  if (offer.cap) rows.push(["上限", formatOfferValue(offer.cap, pointLabel)]);
  if (offer.expiresText) rows.push(["頁面標示效期", offer.expiresText]);
  for (const [name, value] of rows) {
    const term = document.createElement("dt");
    term.textContent = name;
    const definition = document.createElement("dd");
    definition.textContent = value;
    facts.append(term, definition);
  }

  const evidenceHeading = document.createElement("h3");
  evidenceHeading.textContent = pasted ? "貼上條款原文" : "頁面原文";
  const evidence = document.createElement("p");
  evidence.textContent = offer.evidence;
  const next = document.createElement("div");
  next.className = "audit-next";
  const nextHeading = document.createElement("h3");
  nextHeading.textContent = "要去哪裡確認";
  const checks = document.createElement("ul");
  for (const text of nextChecks(offer, platform, pasted)) {
    const item = document.createElement("li");
    item.textContent = text;
    checks.append(item);
  }
  next.append(nextHeading, checks);
  card.append(label, facts, evidenceHeading, evidence, next);
  return card;
}

export function renderTaiwanResults(offers: StructuredOffer[], platform: TaiwanRetailer, variant?: string, pasted = false): HTMLElement[] {
  return groups.flatMap(([kind, title]) => {
    const matches = offers.filter((offer) => offer.kind === kind);
    if (!matches.length) return [];
    const section = document.createElement("section");
    section.className = "audit-offer-group";
    const heading = document.createElement("h2");
    heading.id = `audit-group-${kind}`;
    heading.textContent = title;
    section.setAttribute("aria-labelledby", heading.id);
    section.append(heading, ...matches.map((offer) => renderOffer(offer, platform, variant, pasted)));
    return [section];
  });
}

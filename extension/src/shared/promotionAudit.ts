export const AUDIT_REQUEST = "DEHYPE_GET_PROMOTION_SNAPSHOT";
export const AUDIT_AI_REQUEST = "DEHYPE_CLASSIFY_PROMOTIONS";
export const MAX_AUDIT_LINES = 18;

export const promotionKinds = ["discount", "coupon", "shipping"] as const;
export type PromotionKind = typeof promotionKinds[number];
export type AuditStatus = "supported" | "conditional" | "insufficient";
export type AuditLine = { role: "claim" | "detail"; text: string };
export type AuditSnapshot = { product: string; variant?: string; lines: AuditLine[] };
export type PromotionCandidate = { line: number; kind: PromotionKind };
export type AuditResult = PromotionCandidate & {
  status: AuditStatus;
  evidence: string[];
  reason: string;
};

const patterns: Record<PromotionKind, RegExp> = {
  discount: /\d\s*%|\bdiscount\b|\bmarkdown\b|折扣|特價|特价|降價|降价/i,
  coupon: /\bcoupons?\b|\bvouchers?\b|\bpromo code\b|優惠券|优惠券|折價券|領券|领券/i,
  shipping: /\b(?:shipping|delivery)\b|免運|免运|包郵|包邮|運費|运费/i,
};
const condition = /\b(?:up to|only|minimum|min\.? spend|eligible|selected|first order|new (?:users|customers)|orders? (?:over|of|above)|excludes?)\b|最高|指定|僅限|仅限|滿額|滿\s*\d|满\s*\d|首單|首单/i;
const itemShipping = /^(?:free shipping (?:for|on) this item|this item ships free|此商品免[運运])[.!。]?$/i;
const genericFreeShipping = /^(?:free shipping|免[運运]|包[郵邮])[.!。]?$/i;

export function cleanAuditText(text: string): string {
  return text.replace(/https?:\/\/\S+/gi, "[link removed]")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email removed]")
    .replace(/\s+/g, " ").trim().slice(0, 220);
}

export function isAuditLines(value: unknown): value is AuditLine[] {
  return Array.isArray(value) && value.length <= MAX_AUDIT_LINES && value.every(
    (line: unknown) => typeof line === "object" && line !== null &&
      "role" in line && (line.role === "claim" || line.role === "detail") &&
      "text" in line && typeof line.text === "string" && line.text.length > 0 && line.text.length <= 220,
  );
}

export function isAuditSnapshot(value: unknown): value is AuditSnapshot {
  return typeof value === "object" && value !== null &&
    "product" in value && typeof value.product === "string" &&
    (!("variant" in value) || value.variant === undefined || typeof value.variant === "string") &&
    "lines" in value && isAuditLines(value.lines);
}

export function parsePromotionCandidates(value: unknown, lines: AuditLine[]): PromotionCandidate[] | null {
  if (typeof value !== "object" || value === null || !("version" in value) || value.version !== 1 ||
    !("claims" in value) || !Array.isArray(value.claims) || value.claims.length > lines.length * promotionKinds.length) return null;
  const candidates: PromotionCandidate[] = [];
  for (const item of value.claims as unknown[]) {
    if (typeof item !== "object" || item === null ||
      !("line" in item) || typeof item.line !== "number" || !Number.isInteger(item.line) ||
      lines[item.line]?.role !== "claim" || !("kind" in item)) return null;
    const kind = promotionKinds.find((option) => option === item.kind);
    if (!kind) return null;
    candidates.push({ line: item.line, kind });
  }
  return candidates;
}

export function auditPromotions(
  lines: AuditLine[],
  aiCandidates: PromotionCandidate[] = [],
): AuditResult[] {
  const candidates = lines.flatMap(({ role, text }, line) => role === "claim"
    ? promotionKinds.filter((kind) => patterns[kind].test(text)).map((kind) => ({ line, kind }))
    : []);
  const unique = new Map([...candidates, ...aiCandidates].map((entry) => [`${entry.line}:${entry.kind}`, entry]));
  const claims = [...unique.values()];
  return claims.map((entry) => auditClaim(lines, entry, claims));
}

function auditClaim(lines: AuditLine[], entry: PromotionCandidate, claims: PromotionCandidate[]): AuditResult {
  const { line, kind } = entry;
  const claim = lines[line]?.text ?? "";
  const hasAnotherOfferOfSameKind = claims.some((candidate) => candidate.line !== line && candidate.kind === kind);
  const details = hasAnotherOfferOfSameKind ? [] : lines.filter((row) => row.role === "detail" && row.text !== claim);
  const conditions = [claim, ...details.map((row) => row.text)]
    .filter((text) => patterns[kind].test(text) && condition.test(text));
  if (conditions.length) return {
    ...entry, status: "conditional", evidence: [...new Set(conditions)],
    reason: "The wording includes a limit or eligibility condition. Check it against your selection or cart.",
  };

  const shipping = details.find((row) => itemShipping.test(row.text));
  if (kind === "shipping" && genericFreeShipping.test(claim) && shipping) {
    return { ...entry, status: "supported", evidence: [shipping.text],
      reason: "The product details explicitly list free shipping for this item. Final delivery terms can vary." };
  }

  const missing = {
    discount: "A verified reference price and a discount for the selected variant are needed.",
    coupon: "The product page does not establish which items, accounts, or orders qualify for this coupon.",
    shipping: "Item-specific shipping terms or a destination quote are needed.",
  };
  return { ...entry, status: "insufficient", evidence: [], reason: missing[kind] };
}

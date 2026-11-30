export const MAX_STRUCTURED_OFFERS = 12;
export const taiwanRetailers = { shopee: "蝦皮", momo: "momo", pchome: "PChome 24h" } as const;
export type TaiwanRetailer = keyof typeof taiwanRetailers;

export function isTaiwanRetailer(value: unknown): value is TaiwanRetailer {
  return typeof value === "string" && Object.hasOwn(taiwanRetailers, value);
}

const offerKinds = ["instant-discount", "shipping-discount", "reward"] as const;
const issuers = ["seller", "platform", "unknown"] as const;
const scopes = ["item", "seller", "order", "unknown"] as const;
const units = ["TWD", "points", "percent", "full-shipping"] as const;
const requirements = [
  "claim", "register", "shipping-method", "selected-items", "account", "payment-method",
  "excluded-items", "no-stacking", "quota", "app", "lottery", "cumulative",
] as const;
const pointLabels = ["蝦幣", "mo幣", "mo點", "P幣"] as const;

type OfferScope = (typeof scopes)[number];
type OfferRequirement = (typeof requirements)[number];
type OfferValue = { unit: (typeof units)[number]; value: number };

export interface StructuredOffer {
  kind: (typeof offerKinds)[number];
  issuer: (typeof issuers)[number];
  scope: OfferScope;
  benefit?: OfferValue;
  minimumTwd?: number;
  cap?: { unit: "TWD" | "points"; value: number };
  expiresText?: string;
  itemExcluded?: true;
  pointLabel?: (typeof pointLabels)[number];
  requirements: OfferRequirement[];
  evidence: string;
}

export interface OfferContext {
  eligibleSubtotalsTwd?: Partial<Record<Exclude<OfferScope, "unknown">, number>>;
  checkoutEligibility?: boolean;
  observedProduct?: boolean;
}

export type OfferVerdict = "eligible" | "ineligible" | "unknown";

export function evaluateOffer(offer: StructuredOffer, context: OfferContext = {}): OfferVerdict {
  if (offer.itemExcluded && context.observedProduct) return "ineligible";
  const subtotal = offer.scope === "unknown" ? undefined : context.eligibleSubtotalsTwd?.[offer.scope];
  if (offer.minimumTwd !== undefined && isAmount(subtotal) && subtotal < offer.minimumTwd) return "ineligible";
  if (context.checkoutEligibility === false) return "ineligible";
  return context.checkoutEligibility === true ? "eligible" : "unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf(options: readonly string[], value: unknown): boolean {
  return typeof value === "string" && options.includes(value);
}

function isAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isOfferValue(value: unknown, allowedUnits: readonly string[]): boolean {
  return isRecord(value) && isOneOf(allowedUnits, value.unit) && isAmount(value.value) &&
    (value.unit !== "percent" || value.value <= 100) &&
    (value.unit !== "full-shipping" || value.value === 100);
}

function isStructuredOffer(value: unknown): value is StructuredOffer {
  return isRecord(value) && isOneOf(offerKinds, value.kind) &&
    isOneOf(issuers, value.issuer) && isOneOf(scopes, value.scope) &&
    (value.benefit === undefined || isOfferValue(value.benefit, units)) &&
    (value.minimumTwd === undefined || isAmount(value.minimumTwd)) &&
    (value.cap === undefined || isOfferValue(value.cap, ["TWD", "points"])) &&
    (value.expiresText === undefined || (typeof value.expiresText === "string" && value.expiresText.length <= 80)) &&
    (value.itemExcluded === undefined || value.itemExcluded === true) &&
    (value.pointLabel === undefined || isOneOf(pointLabels, value.pointLabel)) &&
    Array.isArray(value.requirements) && value.requirements.length <= requirements.length &&
    value.requirements.every((requirement: unknown) => isOneOf(requirements, requirement)) &&
    typeof value.evidence === "string" && value.evidence.length > 0 && value.evidence.length <= 220;
}

export function isStructuredOffers(value: unknown): value is StructuredOffer[] {
  return Array.isArray(value) && value.length <= MAX_STRUCTURED_OFFERS && value.every(isStructuredOffer);
}

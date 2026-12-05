export const NEUTRALIZATION_UPDATED = "DEHYPE_NEUTRALIZATION_UPDATED";
export const NEUTRALIZATION_EXCERPT_LIMIT = 240;
export const NEUTRALIZATION_DETAIL_LIMIT = 40;

export const neutralizationActionLabels = {
  hidden: "Hidden",
  softened: "Visually toned down",
  rewritten: "Text rewritten",
};

export const neutralizationReasonLabels = {
  countdown: "Countdown or time pressure",
  scarcity: "Limited availability",
  "social-proof": "Popularity or social pressure",
  promotion: "Promotional wording",
  gamification: "Reward or gamified offer",
  upsell: "Upsell",
  recommendation: "Product recommendation",
  "product-copy": "Product text treatment",
};

export interface NeutralizationChange {
  action: keyof typeof neutralizationActionLabels;
  reason: keyof typeof neutralizationReasonLabels;
  before: string;
  after: string;
}

export interface NeutralizationReport {
  changes: NeutralizationChange[];
  total: number;
}

export function neutralizationExcerpt(text: string): string {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > NEUTRALIZATION_EXCERPT_LIMIT
    ? `${compact.slice(0, NEUTRALIZATION_EXCERPT_LIMIT - 1)}…`
    : compact;
}

export function isNeutralizationReport(value: unknown): value is NeutralizationReport {
  if (typeof value !== "object" || value === null || !("changes" in value) || !("total" in value)) return false;
  const { changes, total } = value;
  return Array.isArray(changes) && changes.length <= NEUTRALIZATION_DETAIL_LIMIT &&
    typeof total === "number" && Number.isSafeInteger(total) && total >= changes.length &&
    changes.every((change: unknown) => {
      if (typeof change !== "object" || change === null) return false;
      return "action" in change && typeof change.action === "string" && Object.hasOwn(neutralizationActionLabels, change.action) &&
        "reason" in change && typeof change.reason === "string" && Object.hasOwn(neutralizationReasonLabels, change.reason) &&
        "before" in change && typeof change.before === "string" && change.before.length <= NEUTRALIZATION_EXCERPT_LIMIT &&
        "after" in change && typeof change.after === "string" && change.after.length <= NEUTRALIZATION_EXCERPT_LIMIT;
    });
}

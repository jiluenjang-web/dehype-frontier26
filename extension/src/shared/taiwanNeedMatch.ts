import type { NeedMatchAssessment, NeedMatchItem, NeedMatchResult } from "./needMatch";
import type { UserNeed } from "./userNeed";
import { parseMarketplacePrice, parseTwdPrice } from "./priceComparison";

export const TAIWAN_NEED_MATCH_GET = "DEHYPE_TAIWAN_NEED_MATCH_GET";
export const TAIWAN_NEED_MATCH_UPDATED = "DEHYPE_TAIWAN_NEED_MATCH_UPDATED";
export const TAIWAN_NEED_MATCH_AI = "DEHYPE_TAIWAN_NEED_MATCH_AI";

export interface TaiwanNeedMatchFacts {
  name: string;
  price?: string | undefined;
  variant?: string | undefined;
  description?: string | undefined;
  marketplace?: boolean;
}

export interface TaiwanNeedMatchView {
  result: NeedMatchResult;
  source: "local" | "model";
}

export function evaluateTaiwanNeedMatch(facts: TaiwanNeedMatchFacts, need: UserNeed): NeedMatchResult {
  const price = facts.price ? (facts.marketplace ? parseMarketplacePrice(facts.price) : parseTwdPrice(facts.price, true)) : undefined;
  const amount = price?.price;
  let budget: NeedMatchAssessment | null = null;
  if (need.minBudget !== null || need.maxBudget !== null) {
    if (amount === undefined || !Number.isFinite(amount)) {
      budget = { status: "unknown", explanation: "目前商品頁未顯示可確認的單一標價。" };
    } else {
      const within = amount >= (need.minBudget ?? 0) && amount <= (need.maxBudget ?? Infinity);
      budget = {
        status: within ? "matched" : "mismatched",
        explanation: `頁面標價 ${price?.currency === "TWD" ? "NT$" : `${price?.currency} `}${amount.toLocaleString("zh-TW")}，${within ? "在預算內" : "超出預算範圍"}。`,
      };
    }
  }

  const evidence = [facts.variant, facts.name, facts.description].filter((value): value is string => Boolean(value));
  const evaluate = (items: string[], exclude = false): NeedMatchItem[] => items.map((requirement) => {
    const term = normalize(requirement);
    const supported = term.length >= 2 && evidence.some((value) =>
      !/(?:不含|無添加|沒有|未配備|不支援|不包含|不適用|\b(?:without|not|no)\b)/i.test(value) &&
      value.split(/[|｜【】()[\]（）\n·]/).some((segment) => normalize(segment) === term ||
        (facts.marketplace && /^[a-z0-9][a-z0-9 -]+$/.test(term) &&
          new RegExp(`(?:^|[^a-z0-9])${term}(?:$|[^a-z0-9])`).test(normalize(segment)))));
    return {
      requirement,
      status: supported ? (exclude ? "mismatched" : "matched") : "unknown",
      explanation: supported ? "商品文案或目前選項包含這個明確標示。" : "可讀取的商品資料不足以確認這項條件。",
    };
  });
  return summarizeTaiwanNeedMatch({
    productName: facts.name, budget,
    mustHave: evaluate(need.mustHave), niceToHave: evaluate(need.niceToHave), exclude: evaluate(need.exclude, true),
  });
}

export function applyTaiwanNeedMatchModel(local: NeedMatchResult, model: NeedMatchResult): NeedMatchResult {
  const complete = (items: NeedMatchItem[], suggestions: NeedMatchItem[]): NeedMatchItem[] =>
    items.map((item, index) => {
      const suggestion = suggestions[index];
      return item.status === "unknown" && suggestion?.requirement === item.requirement ? suggestion : item;
    });
  return summarizeTaiwanNeedMatch({
    productName: local.productName, budget: local.budget,
    mustHave: complete(local.mustHave, model.mustHave),
    niceToHave: complete(local.niceToHave, model.niceToHave),
    exclude: complete(local.exclude, model.exclude),
  });
}

function summarizeTaiwanNeedMatch(details: Omit<NeedMatchResult, "status" | "explanation">): NeedMatchResult {
  const required = [...(details.budget ? [details.budget] : []), ...details.mustHave, ...details.exclude];
  const status = required.some((item) => item.status === "mismatched") ? "mismatched"
    : required.length > 0 && required.every((item) => item.status === "matched") ? "matched" : "unknown";
  const explanation = status === "mismatched" ? "至少有一項預算或必要條件不符合。"
    : status === "matched" ? "目前可確認的必要條件符合。"
    : "目前資料不足以確認所有必要條件，請查看各項比對結果。";
  return { ...details, status, explanation };
}

function normalize(value: string): string {
  return value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
}

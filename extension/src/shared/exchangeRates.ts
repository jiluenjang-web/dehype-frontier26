import type { ParsedPrice } from "./priceComparison.js";

export const EXCHANGE_RATE_URL = "https://dehype-exchange-rates.jiluen-jang.chatgpt.site/api/usd-twd.json";

export type ExchangeCurrency = "USD" | "TWD";

export interface ExchangeQuote {
  twdPerUsd: number;
  rateDate: string;
  updatedAt: string;
  source: "cbc" | "frankfurter";
}

export function isExchangeCurrency(value: unknown): value is ExchangeCurrency {
  return value === "USD" || value === "TWD";
}

export async function fetchExchangeRate(fetchRate: typeof fetch = fetch): Promise<ExchangeQuote> {
  let response: Response;
  try {
    response = await fetchRate(EXCHANGE_RATE_URL, {
      cache: "no-store", credentials: "omit", redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error("連不上 Dehype 匯率服務，請確認網路後再試。");
  }
  if (!response.ok) throw new Error("Dehype 暫時無法提供匯率，預算仍無法判定。");

  const payload: unknown = await response.json().catch(() => null);
  if (!isRecord(payload) || (payload.source !== "cbc" && payload.source !== "frankfurter") || typeof payload.rateDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(payload.rateDate) || !Number.isFinite(Date.parse(payload.rateDate)) ||
    typeof payload.updatedAt !== "string" || !Number.isFinite(Date.parse(payload.updatedAt)) ||
    typeof payload.twdPerUsd !== "number" || !Number.isFinite(payload.twdPerUsd) || payload.twdPerUsd <= 0) {
    throw new Error("Dehype 回傳的匯率或更新時間無法驗證。");
  }
  return { twdPerUsd: payload.twdPerUsd, rateDate: payload.rateDate, updatedAt: payload.updatedAt, source: payload.source };
}

export function convertExchangePrice(price: ParsedPrice, target: ExchangeCurrency, quote: ExchangeQuote): ParsedPrice {
  const amount = price.currency === "USD" ? price.price * quote.twdPerUsd : price.price / quote.twdPerUsd;
  const rounded = Math.round((amount + Number.EPSILON) * 100) / 100;
  if (!Number.isFinite(rounded)) throw new Error("換算結果超出可比較的金額範圍。");
  const amountLabel = new Intl.NumberFormat("zh-TW", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(rounded);
  return { price: rounded, currency: target, priceStr: `${target === "TWD" ? "NT$" : "US$"}${amountLabel}` };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const CBC_URL = "https://cpx.cbc.gov.tw/api/OpenData/FTDOpenData_Day";
const CACHE_DURATION_MS = 15 * 60 * 1000;
const PUBLIC_HEADERS = { "Access-Control-Allow-Origin": "*" };
let cachedQuote;
let pendingQuote;

export function latestCbcRate(rows, now = new Date()) {
  if (!Array.isArray(rows)) throw new Error("Invalid CBC exchange-rate dataset.");
  const today = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Taipei" }).format(now);
  let latest;
  for (const row of rows) {
    const date = /^(\d{4})(\d{2})(\d{2})$/.exec(row?.["日期"] ?? "");
    const rawRate = row?.NTD_USD;
    if (!date || typeof rawRate !== "string" || !/^\d+(?:\.\d+)?$/.test(rawRate)) continue;
    const rateDate = `${date[1]}-${date[2]}-${date[3]}`;
    const day = new Date(rateDate);
    const twdPerUsd = Number(rawRate);
    if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== rateDate || rateDate > today ||
      !Number.isFinite(twdPerUsd) || twdPerUsd <= 0) continue;
    if (!latest || rateDate > latest.rateDate) latest = { twdPerUsd, rateDate };
  }
  if (!latest) throw new Error("CBC returned no valid USD/TWD closing rate.");
  return { ...latest, source: "cbc", updatedAt: now.toISOString() };
}

async function refreshQuote() {
  const response = await fetch(CBC_URL, { signal: AbortSignal.timeout(7_000), redirect: "error" });
  if (!response.ok) throw new Error("CBC exchange-rate request failed.");
  const quote = latestCbcRate(await response.json());
  cachedQuote = { quote, expires: Date.now() + CACHE_DURATION_MS };
  return quote;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/usd-twd.json") return new Response("Not found", { status: 404 });
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET" } });
    try {
      const quote = cachedQuote?.expires > Date.now() ? cachedQuote.quote : await (pendingQuote ??= refreshQuote()
        .finally(() => { pendingQuote = undefined; }));
      return Response.json(quote, { headers: { ...PUBLIC_HEADERS, "Cache-Control": "public, max-age=0, s-maxage=900" } });
    } catch {
      return Response.json({ error: "Closing rate unavailable" }, { status: 503, headers: { ...PUBLIC_HEADERS, "Cache-Control": "no-store" } });
    }
  },
};

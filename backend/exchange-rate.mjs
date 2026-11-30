const CBC_URL = "https://cpx.cbc.gov.tw/api/OpenData/FTDOpenData_Day";
const CBC_TABLE_URL = "https://www.cbc.gov.tw/tw/lp-645-1.html";
const FRANKFURTER_URL = "https://api.frankfurter.dev/v2/rate/USD/TWD";
const CACHE_DURATION_MS = 15 * 60 * 1000;
const PUBLIC_HEADERS = { "Access-Control-Allow-Origin": "*" };
let cachedQuote;
let pendingQuote;

export function latestCbcRate(rows, now = new Date()) {
  if (!Array.isArray(rows)) throw new Error("Invalid CBC exchange-rate dataset.");
  const today = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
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

async function getFeed(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_000);
  let response;
  try {
    response = await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

async function cbcTableQuote() {
  const html = await (await getFeed(CBC_TABLE_URL)).text();
  const rows = [...html.matchAll(/<td data-th="標題\(日期\)">\s*<span>(\d{4})\/(\d{2})\/(\d{2})<\/span>\s*<\/td>\s*<td data-th="NTD\/USD">\s*<span>(\d+(?:\.\d+)?)<\/span>\s*<\/td>/g)];
  return latestCbcRate(rows.map(([, y, m, d, rate]) => ({ "日期": `${y}${m}${d}`, NTD_USD: rate })));
}

async function frankfurterQuote() {
  const { date, base, quote, rate } = await (await getFeed(FRANKFURTER_URL)).json();
  if (base !== "USD" || quote !== "TWD" || typeof rate !== "number" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error("Invalid reference-rate response.");
  }
  return { ...latestCbcRate([{ "日期": date.replaceAll("-", ""), NTD_USD: String(rate) }]), source: "frankfurter" };
}

async function refreshQuote() {
  const quote = await getFeed(CBC_URL).then((response) => response.json()).then((rows) => latestCbcRate(rows))
    .catch((error) => {
      console.warn("CBC JSON source unavailable:", error instanceof Error ? error.message : "Unknown error");
      return cbcTableQuote();
    }).catch((error) => {
      console.warn("CBC closing-rate table unavailable:", error instanceof Error ? error.message : "Unknown error");
      return frankfurterQuote();
    });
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
    } catch (error) {
      console.warn("CBC closing rate unavailable:", error instanceof Error ? error.message : "Unknown error");
      const status = error instanceof Error ? /^HTTP \d{3}$/.exec(error.message)?.[0] ?? error.name : "Error";
      return Response.json({ error: "Closing rate unavailable", status }, { status: 503, headers: { ...PUBLIC_HEADERS, "Cache-Control": "no-store" } });
    }
  },
};

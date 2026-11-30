import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const cbcUrl = "https://cpx.cbc.gov.tw/api/OpenData/FTDOpenData_Day";

export function latestCbcRate(rows, now = new Date()) {
  if (!Array.isArray(rows)) throw new Error("CBC returned an invalid exchange-rate dataset.");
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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const target = resolve(process.argv[2] ?? "website/dist/api/usd-twd.json");
  const response = await fetch(cbcUrl, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`CBC exchange-rate request failed (${response.status}).`);
  const quote = latestCbcRate(await response.json());
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(quote)}\n`, "utf8");
  console.log(`Published CBC closing rate for ${quote.rateDate}.`);
}

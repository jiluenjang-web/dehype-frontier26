import type { StructuredOffer, TaiwanRetailer } from "../shared/structuredOffers";

const amount = "(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d{1,2}))?(?!\\d|[.,]\\d|\\s*%)";
const money = `(?:NT\\s*)?\\$?\\s*${amount}`;
const sellerCoupon = /(?:賣場|賣家)(?:專屬)?(?:優惠|折價|折扣)券|單店抵用券|商店抵用券/;
const platformCoupon = /(?:蝦皮|momo|PChome|平台|全站)(?:專屬)?(?:優惠|折價|折扣)券/i;
const shippingDiscount = /免運券|運費(?:抵用券|折抵|折扣)|(?:滿|享|限|此商品).{0,24}免運|^免運(?:費)?$/;
const pointUnits: Record<TaiwanRetailer, string> = {
  shopee: "蝦幣",
  momo: "mo(?:mo)?\\s*[幣點]",
  pchome: "P幣|(?<![A-Z])P(?![A-Z0-9])",
};

function getPointLabel(text: string, retailer: TaiwanRetailer): StructuredOffer["pointLabel"] {
  if (retailer === "shopee" || retailer === "pchome") return retailer === "shopee" ? "蝦幣" : "P幣";
  const labels = new Set(Array.from(text.matchAll(/mo(?:mo)?\s*([幣點])/gi), (match) => match[1]));
  if (labels.size !== 1) return undefined;
  return labels.has("幣") ? "mo幣" : "mo點";
}

function readAmount(match: RegExpMatchArray | null): number | undefined {
  if (!match?.[1]) return undefined;
  const value = Number(`${match[1].replaceAll(",", "")}${match[2] ? `.${match[2]}` : ""}`);
  return Number.isFinite(value) ? value : undefined;
}

export function parseShopeeOffer(evidence: string): StructuredOffer | undefined {
  return parseTaiwanOffer(evidence, "shopee");
}

export function parseTaiwanOffer(evidence: string, retailer: TaiwanRetailer): StructuredOffer | undefined {
  const text = evidence.normalize("NFKC");
  // Late-delivery compensation is not a discount on the current purchase.
  if (retailer === "shopee" && /配達|送達|到貨/.test(text) && /作為補償|逾時補償/.test(text)) return;
  const points = `(?:${pointUnits[retailer]})`;
  const seller = sellerCoupon.test(text);
  const platform = platformCoupon.test(text);
  const shipping = shippingDiscount.test(text);
  const momoCard = retailer === "momo" && /刷\s*mo(?:mo)?卡/i.test(text);
  const itemExcluded = retailer === "momo" && /^(?:本商品|此商品|特惠商品)[,\s]*不適用折價券[。.]?$/.test(text);
  const reward = new RegExp(`${points}(?:回饋|回贈)|(?:回饋|送).{0,18}${points}|\\d+\\s*%\\s*${points}`, "i").test(text) ||
    (retailer !== "shopee" && /登[記錄].{0,12}(?:送|回饋|抽)|刷卡.{0,12}回饋|聯名卡.{0,10}(?:回饋|最高)/.test(text)) ||
    (momoCard && /回饋/.test(text));
  const redemption = new RegExp(`${points}(?:可)?(?:折抵|抵用|折扣)|(?:折抵|抵用).{0,12}${points}`, "i").test(text);
  const sale = retailer !== "shopee" && /折扣金|折價券|抵用券|滿額折|滿.{0,18}(?:現折|折\s*[$\d]|享\s*\d+(?:\.\d)?\s*折)/.test(text);
  if (!(seller || platform || shipping || reward || redemption || sale || /優惠券|折價券/.test(text))) return;

  // Multiple different benefits in one block cannot be assigned the same terms.
  if ((shipping && (reward || redemption)) || (reward && redemption) || (seller && platform)) return;
  const kind = shipping ? "shipping-discount" : reward ? "reward" : "instant-discount";
  const issuer = seller ? "seller" : platform ? "platform" : "unknown";
  const explicitScopes = [
    ["item", /單件|單品|每件/],
    ["seller", /單一賣場|同一賣場|賣場(?:小計|滿)|同賣場|單店抵用券|商店抵用券/],
    ["order", /訂單小計|整筆訂單|訂單滿|單筆訂單|單筆刷卡/],
  ] as const;
  const matchedScopes = explicitScopes.filter(([, pattern]) => pattern.test(text));
  const scope = itemExcluded ? "item" : /累[計積]/.test(text) ? "unknown"
    : matchedScopes.length === 1 ? matchedScopes[0]?.[0] ?? "unknown"
    : !matchedScopes.length && /單筆滿/.test(text) ? "order" : "unknown";
  const minimumPattern = new RegExp(`(?:最低消費|低消|消費滿|訂單滿|滿|單筆達)\\s*[:：]?\\s*${money}(?!\\s*(?:件|入|${points}))`, "gi");
  const minimums = new Set(Array.from(text.matchAll(minimumPattern), readAmount));
  const minimumTwd = minimums.size === 1 ? [...minimums][0] : undefined;
  const expiresText = text.match(/(?:有效期限|有效日期|使用期限|有效至|使用至|截止至)\s*[:：]?\s*((?:\d{4}[./-])?\d{1,2}[./-]\d{1,2}(?:\s+\d{1,2}:\d{2})?|(?:\d{4}年)?\d{1,2}月\d{1,2}日(?:\s+\d{1,2}:\d{2})?)/)?.[1];
  const requirements: StructuredOffer["requirements"] = [];
  if (/領券|先領|領取|已領取/.test(text)) requirements.push("claim");
  if (/登記|登錄/.test(text)) requirements.push("register");
  if (/限.{0,12}(?:店到店|超商|宅配)|指定物流|僅限超取/.test(text)) requirements.push("shipping-method");
  if (/指定(?:商品|品項|規格|品)|部分商品/.test(text)) requirements.push("selected-items");
  if (/限(?:新客|會員)|新客|首購|首單/.test(text)) requirements.push("account");
  if (momoCard || /指定(?:付款|支付|信用卡)|限刷|刷指定|聯名卡|實際刷卡|持卡人|限.{0,5}(?:Pay|信用卡)/i.test(text)) requirements.push("payment-method");
  if (itemExcluded || /(?:不適用|不適合).{0,12}(?:商品|品項)|(?:商品|品項).{0,12}不適用|排除|除外|不含.{0,10}(?:商品|票券)/.test(text)) requirements.push("excluded-items");
  if (/不可.{0,12}(?:併用|並用|合併|搭配)|不得.{0,12}(?:併用|並用|合併)|每(?:項商品|件|單).{0,8}限.{0,4}[一1]張/.test(text)) requirements.push("no-stacking");
  if (/限量|額滿為止|額滿即|限\s*\d+\s*名|名額|贈完為止/.test(text)) requirements.push("quota");
  if (/(?<!不)(?:限|僅限|指定)\s*APP|APP\s*(?:限定|下單)/i.test(text) && !/不限\s*APP/i.test(text)) requirements.push("app");
  if (/登記抽|有機會抽|抽獎/.test(text)) requirements.push("lottery");
  if (/累[計積]/.test(text)) requirements.push("cumulative");

  const isRange = /\d\s*(?:~|～|至|-)\s*(?:NT\s*)?\$?\s*\d/.test(expiresText ? text.replace(expiresText, "") : text);
  const capMatch = text.match(new RegExp(`(?:最高|上限)\\s*(?:折抵?|回饋|送)?\\s*${money}(?!\\s*(?:%|折|件|入|名))(\\s*${points})?`, "i"));
  const capValue = isRange ? undefined : readAmount(capMatch);
  const cap = capValue === undefined || (reward && !capMatch?.[3] && !capMatch?.[0].includes("$")) ? undefined
    : { unit: capMatch?.[3] ? "points" as const : "TWD" as const, value: capValue };
  // Remove caps before finding a base benefit, and do not turn ranges into fixed amounts.
  const base = capMatch ? text.replace(capMatch[0], "") : text;
  const rate = reward ? base.match(new RegExp(`(?:${points}回饋\\s*|回饋\\s*)(\\d+(?:\\.\\d+)?)\\s*%|(\\d+(?:\\.\\d+)?)\\s*%\\s*${points}`, "i"))
    : base.match(/(?:折扣|折抵)\s*(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%\s*(?:折扣|折抵)/);
  const rateText = rate?.[1] ?? rate?.[2] ?? (momoCard ? base.match(/刷\s*mo(?:mo)?卡\s*享\s*(\d+(?:\.\d+)?)\s*%/i)?.[1] : undefined);
  const percent = rateText === undefined ? undefined : Number(rateText);
  const taiwanRateText = kind === "instant-discount" && !redemption && !/最高|最低/.test(base)
    ? base.match(/(?:^|[^\d.$\-～~])([1-9](?:\.\d|\d)?)\s*折(?!\s*(?:起|NT|\$|[\d.]))/)?.[1] : undefined;
  const taiwanRate = taiwanRateText === undefined ? undefined
    : Math.round(Number(taiwanRateText) * (/^\d{2}$/.test(taiwanRateText) ? 1 : 10));
  const fixed = readAmount(reward
    ? base.match(new RegExp(`(?:回饋|送)\\s*${amount}\\s*${points}`, "i"))
    : redemption ? base.match(new RegExp(`(?:折抵|抵用)\\s*${amount}\\s*${points}`, "i"))
    : base.match(new RegExp(`(?:現折|折抵|折)\\s*${money}(?!\\s*(?:件|入|折|${points}))`, "i")));
  const benefit: StructuredOffer["benefit"] = isRange || requirements.includes("lottery") ? undefined :
    percent !== undefined && percent <= 100 && !/最高[^，。;]*%/.test(base) ? { unit: "percent", value: percent }
    : taiwanRate !== undefined ? { unit: "percent", value: 100 - taiwanRate }
    : fixed !== undefined ? { unit: reward || redemption ? "points" : "TWD", value: fixed }
    : shipping && /免運(?!券)/.test(text) ? { unit: "full-shipping", value: 100 } : undefined;

  const pointLabel = retailer === "shopee" || (benefit?.unit !== "points" && cap?.unit !== "points")
    ? undefined : getPointLabel(text, retailer);
  return {
    kind, issuer, scope, requirements, evidence,
    ...(minimumTwd !== undefined && { minimumTwd }),
    ...(expiresText && { expiresText }),
    ...(cap && { cap }),
    ...(benefit && { benefit }),
    ...(pointLabel && { pointLabel }),
    ...(itemExcluded && { itemExcluded: true }),
  };
}

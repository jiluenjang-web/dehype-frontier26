export const EBAY_DESCRIPTION_REQUEST = "DEHYPE_EBAY_DESCRIPTION_REQUEST";
export const EBAY_DESCRIPTION_FRAME = "DEHYPE_EBAY_DESCRIPTION_FRAME";
export const EBAY_DESCRIPTION_LIMIT = 600;
export const EBAY_DESCRIPTION_LINE_LIMIT = 450;
export const EBAY_DESCRIPTION_MAX_LINES = 6;

export type EbayDescriptionOperation = { action: "scan" } | { action: "restore"; token: string }
  | { action: "apply"; token: string; lines: string[] };

export function ebayDescriptionItem(url: string): string | undefined {
  try {
    const source = new URL(url);
    if (source.origin === "https://itm.ebaydesc.com" && !source.username && !source.password) {
      return /^\/itmdesc\/(\d{9,15})\/?$/.exec(source.pathname)?.[1];
    }
  } catch { /* Unsupported URL. */ }
  return undefined;
}

export function isEbayDescriptionOperation(value: unknown): value is EbayDescriptionOperation {
  if (typeof value !== "object" || value === null || !("action" in value)) return false;
  if (value.action === "scan") return true;
  if (!("token" in value) || typeof value.token !== "string" || !/^[a-f\d-]{36}$/i.test(value.token)) return false;
  return value.action === "restore" || (value.action === "apply" && "lines" in value && isEbayDescriptionLines(value.lines));
}

export function isEbayDescriptionLines(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= EBAY_DESCRIPTION_MAX_LINES && value.every((line) =>
    typeof line === "string" && line.length <= EBAY_DESCRIPTION_LINE_LIMIT && !/[\r\n]/.test(line)) && value.join("\n").length <= EBAY_DESCRIPTION_LIMIT;
}

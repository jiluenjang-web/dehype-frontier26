import { taiwanRetailers, type TaiwanRetailer } from "./structuredOffers";

export const retailers = { ...taiwanRetailers, amazon: "Amazon", ebay: "eBay" } as const;
export type Retailer = keyof typeof retailers;
export type UsRetailer = Exclude<Retailer, TaiwanRetailer>;

export function isRetailer(value: unknown): value is Retailer {
  return typeof value === "string" && Object.hasOwn(retailers, value);
}

export function isUsRetailer(value: Retailer): value is UsRetailer {
  return value === "amazon" || value === "ebay";
}

import { describe, expect, it } from "vitest";
import { evaluateOffer, isStructuredOffers } from "../shared/structuredOffers";
import { parseShopeeOffer } from "./taiwanOfferWording";

describe("Shopee promotion wording", () => {
  it("keeps the evidence, minimum, discount, cap, expiry and claim requirement separate", () => {
    const evidence = "賣場優惠券 同一賣場滿 NT$1,299，折$120，最高折$150，有效期限 12.15，立即領取";
    const offer = parseShopeeOffer(evidence);
    expect(offer).toEqual({
      evidence, kind: "instant-discount", issuer: "seller", scope: "seller",
      minimumTwd: 1299, benefit: { unit: "TWD", value: 120 },
      cap: { unit: "TWD", value: 150 }, expiresText: "12.15", requirements: ["claim"],
    });
    expect(isStructuredOffers([offer])).toBe(true);
    expect(evaluateOffer(offer!)).toBe("unknown");
    expect(evaluateOffer(offer!, { eligibleSubtotalsTwd: { seller: 1000, order: 1500 } })).toBe("ineligible");
    expect(evaluateOffer(offer!, { eligibleSubtotalsTwd: { seller: 1500 } })).toBe("unknown");
    expect(evaluateOffer(offer!, { checkoutEligibility: true })).toBe("eligible");
    expect(evaluateOffer(offer!, { checkoutEligibility: false })).toBe("ineligible");
  });

  it.each([
    ["平台優惠券 8.8折 低消$799", { issuer: "platform", kind: "instant-discount", minimumTwd: 799, benefit: { unit: "percent", value: 12 } }],
    ["賣場優惠券 85折", { issuer: "seller", benefit: { unit: "percent", value: 15 } }],
    ["運費抵用券 訂單滿$490超取免運 限指定物流", { kind: "shipping-discount", scope: "order", minimumTwd: 490, benefit: { unit: "full-shipping", value: 100 }, requirements: ["shipping-method"] }],
    ["10% 蝦幣回饋 低消$1,000 上限100蝦幣 需登記", { kind: "reward", benefit: { unit: "percent", value: 10 }, cap: { unit: "points", value: 100 }, requirements: ["register"] }],
    ["蝦幣折抵 會員可折抵 80 蝦幣", { kind: "instant-discount", benefit: { unit: "points", value: 80 } }],
  ])("normalizes %s", (evidence, expected) => {
    expect(parseShopeeOffer(evidence)).toMatchObject(expected);
  });

  it("keeps range wording, quantities and conflicting minimums from becoming money values", () => {
    expect(parseShopeeOffer("賣場優惠券 折$50～$100")?.benefit).toBeUndefined();
    expect(parseShopeeOffer("賣場優惠券 85折起 滿 2 件")?.minimumTwd).toBeUndefined();
    expect(parseShopeeOffer("賣場優惠券 85折起 滿 2 件")?.benefit).toBeUndefined();
    expect(parseShopeeOffer("賣場優惠券 最高8.5折")?.cap).toBeUndefined();
    expect(parseShopeeOffer("平台優惠券 最低消費$490 低消$990")?.minimumTwd).toBeUndefined();
    expect(parseShopeeOffer("平台優惠券 免運券 10%蝦幣回饋")).toBeUndefined();
    expect(isStructuredOffers([{ ...parseShopeeOffer("優惠券"), minimumTwd: Infinity }])).toBe(false);
  });
});

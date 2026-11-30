import { describe, expect, it } from "vitest";
import { applyTaiwanNeedMatchModel, evaluateTaiwanNeedMatch } from "./taiwanNeedMatch";
import { emptyUserNeed } from "./userNeed";

describe("Taiwan retailer Need Match", () => {
  it("compares the listed TWD price and keeps missing criteria uncertain", () => {
    const result = evaluateTaiwanNeedMatch({
      name: "保溫杯｜不鏽鋼", price: "NT$1,250", variant: "深藍色", description: "不含｜香料",
    }, {
      ...emptyUserNeed(), budgetCurrency: "TWD", minBudget: 1_250, maxBudget: 1_250,
      mustHave: ["不鏽鋼"], niceToHave: ["吸管"], exclude: ["深藍色", "香料"],
    });
    expect(result.budget?.status).toBe("matched");
    expect(result.mustHave.map(({ status }) => status)).toEqual(["matched"]);
    expect(result.niceToHave.map(({ status }) => status)).toEqual(["unknown"]);
    expect(result.exclude.map(({ status }) => status)).toEqual(["mismatched", "unknown"]);
    expect(result.status).toBe("mismatched");
  });

  it("does not assume a price from a range or a foreign currency", () => {
    const need = { ...emptyUserNeed(), budgetCurrency: "TWD" as const, maxBudget: 500 };
    for (const price of [undefined, "$300–$650", "US$30", "優惠券折 $20"]) {
      expect(evaluateTaiwanNeedMatch({ name: "保溫杯", price }, need).budget?.status).toBe("unknown");
    }
    expect(evaluateTaiwanNeedMatch({ name: "保溫杯", price: "501 元" }, need).budget?.status).toBe("mismatched");
  });

  it("lets AI fill unknown criteria while preserving confirmed facts", () => {
    const local = evaluateTaiwanNeedMatch({ name: "保溫杯", price: "600 元", variant: "紅色" }, {
      ...emptyUserNeed(), budgetCurrency: "TWD", maxBudget: 500, mustHave: ["不鏽鋼"], exclude: ["紅色"],
    });
    const matched = { status: "matched", explanation: "AI 判定符合" } as const;
    const result = applyTaiwanNeedMatchModel(local, {
      ...local, budget: matched, mustHave: [{ requirement: "不鏽鋼", ...matched }], exclude: [{ requirement: "紅色", ...matched }],
    });
    expect(result.budget?.status).toBe("mismatched");
    expect(result.mustHave[0]?.status).toBe("matched");
    expect(result.exclude[0]?.status).toBe("mismatched");
  });
});

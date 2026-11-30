import process from "node:process";
import { readFile, writeFile } from "node:fs/promises";
import { URL } from "node:url";
import { createServer } from "vite";

const syntheticCases = [
  { id: "brass-coupon", kind: "coupon", expectedStatus: "conditional",
    text: "Redeem the coupon with the Brass finish, on baskets totaling $80 or more, for accounts placing their inaugural order.",
    terms: { variant: "Brass finish", minimumSpend: "$80 or more", customerEligibility: "inaugural order" } },
  { id: "family-shipping", kind: "shipping", expectedStatus: "conditional",
    text: "Free shipping on orders over $60, available to new customers.",
    terms: { minimumSpend: "$60", customerEligibility: "new customers" } },
  { id: "selected-discount", kind: "discount", expectedStatus: "conditional",
    text: "25% off applies to the 750 mL steel bottle only.",
    terms: { variant: "750 mL steel bottle" } },
  { id: "traditional-chinese", kind: "coupon", expectedStatus: "conditional",
    text: "優惠券限霧黑款，單筆達 NT$800 才能使用，供從未下單的會員領取。",
    terms: { variant: "霧黑款", minimumSpend: "NT$800", customerEligibility: "從未下單" } },
  { id: "plain-discount", kind: "discount", expectedStatus: "insufficient",
    text: "52% off today.", terms: {} },
  { id: "plain-shipping", kind: "shipping", expectedStatus: "supported",
    text: "Free shipping for this item.", terms: {} },
  { id: "savings-versus-spend", kind: "coupon", expectedStatus: "insufficient",
    text: "Save $10 with this coupon.", terms: {} },
  { id: "unrelated-specification", kind: null, expectedStatus: null,
    text: "Stainless steel body with a 500 mL capacity.", terms: {} },
];

const args = process.argv.slice(2);
const retailFiles = {
  "--retail": "../docs/retail-promotion-cases.json",
  "--retail-followup": "../docs/retail-promotion-followup-cases.json",
};
const customCases = Object.hasOwn(retailFiles, args[0]);
const caseFile = customCases ? retailFiles[args.shift()] : null;
const cases = customCases
  ? JSON.parse(await readFile(new URL(caseFile, import.meta.url), "utf8"))
  : syntheticCases;
const endpoint = args[0] ? new URL(args[0]) : null;
if (endpoint && (endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1" ||
  endpoint.pathname !== "/v1/chat/completions" || endpoint.username || endpoint.password)) {
  throw new Error("Pass a loopback llama.cpp endpoint such as http://127.0.0.1:18765/v1/chat/completions.");
}
const model = args[1] ?? "Qwen2.5-1.5B-Instruct-Q4_K_M";

async function infer(prompt, input) {
  const response = await globalThis.fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model, temperature: 0, seed: 42, max_tokens: 450,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: prompt }, { role: "user", content: input }],
    }),
    signal: globalThis.AbortSignal.timeout(40000),
  });
  if (!response.ok) throw new Error(`Model server returned HTTP ${response.status}.`);
  const result = await response.json();
  const payload = result.choices?.[0]?.message?.content;
  try {
    return JSON.parse(payload);
  } catch {
    return undefined;
  }
}

function score(fixture, findings) {
  const matched = findings.find(({ kind }) => kind === fixture.kind);
  const unexpectedClaims = findings.filter(({ kind }) => kind !== fixture.kind).length;
  const terms = findings.flatMap(({ kind, terms = [] }) => terms
    .filter(({ field }) => field !== "unclassified").map((term) => ({ ...term, kind })));
  const hits = terms.filter(({ kind, field, quote }) =>
    kind === fixture.kind && fixture.terms[field] && quote.includes(fixture.terms[field])).length;
  return {
    correctStatus: (matched?.status ?? null) === fixture.expectedStatus && unexpectedClaims === 0,
    hits,
    wrong: terms.length - hits,
    missing: Object.keys(fixture.terms).length - hits,
  };
}

const vite = await createServer({ configFile: false, appType: "custom", server: { middlewareMode: true, ws: false } });
try {
  const { auditPromotions, parsePromotionCandidates, promotionPromptInput, PROMOTION_PROMPT, readPastedPromotion } =
    await vite.ssrLoadModule("/extension/src/shared/promotionAudit.ts");
  const results = [];
  for (const fixture of cases) {
    const { lines } = readPastedPromotion(fixture.text);
    const localFindings = auditPromotions(lines);
    const local = score(fixture, localFindings);
    if (customCases) local.findings = localFindings;
    let ai = null;
    if (endpoint) {
      const raw = await infer(PROMOTION_PROMPT, promotionPromptInput(lines));
      const accepted = parsePromotionCandidates(raw, lines);
      const findings = auditPromotions(lines, accepted ?? []);
      ai = { ...score(fixture, findings), responseAccepted: accepted !== null, raw };
      if (customCases) ai.findings = findings;
    }
    results.push({ ...fixture, local, ai });
  }
  const totals = (field) => results.reduce((sum, row) => {
    const result = row[field];
    if (result) {
      sum.statusMatches += Number(result.correctStatus);
      sum.hits += result.hits;
      sum.wrong += result.wrong;
      sum.missing += result.missing;
    }
    return sum;
  }, { statusMatches: 0, hits: 0, wrong: 0, missing: 0 });
  const report = { model: endpoint ? model : null, total: results.length, local: totals("local"),
    ai: endpoint ? totals("ai") : null, cases: results };
  if (args[2]) {
    await writeFile(args[2], `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({ model: report.model, total: report.total, local: report.local, ai: report.ai }));
  } else {
    console.log(JSON.stringify(report, null, 2));
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await vite.close();
}

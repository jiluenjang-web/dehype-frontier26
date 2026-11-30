import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import process from "node:process";
import { createServer as createViteServer } from "vite";

const [runnerPath, weightsPath, evidencePath, recorderPath] = process.argv.slice(2);
if (!runnerPath || !weightsPath) {
  throw new Error("Usage: node scripts/serve-live-reviewer.mjs LLAMA_SERVER MODEL.gguf [evidence.json]");
}
const model = "Qwen2.5-1.5B-Instruct-Q4_K_M";
const host = "127.0.0.1";
const modelPort = 18765;
const viewer = `http://${host}:18766`;
const endpoint = `http://${host}:${modelPort}`;
const key = randomUUID();
const html = (await readFile("dist/reviewer.html", "utf8"))
  .replace("<head>", '<head><meta name="dehype-local-qwen" content="1">')
  .replace("Choose the coupon eligibility sample for an offline comparison with a simulated AI response.",
    "Choose the coupon eligibility sample for an on-device Qwen comparison.");
const vite = await createViteServer({ configFile: false, appType: "custom", server: { middlewareMode: true, ws: false } });
const { COUPON_REVIEWER_SAMPLE, PROMOTION_PROMPT, auditPromotions, parsePromotionCandidates,
  promotionPromptInput, readPastedPromotion } = await vite.ssrLoadModule("/extension/src/shared/promotionAudit.ts");
await vite.close();
const { lines } = readPastedPromotion(COUPON_REVIEWER_SAMPLE);
const recorder = recorderPath ? await readFile(recorderPath, "utf8") : null;
const args = ["-m", weightsPath, "--host", host, "--port", String(modelPort), "--no-webui",
  "--alias", model, "-c", "3072", "-ngl", "0", "-t", "6", "--cors-origins", "localhost"];
const runner = spawn(runnerPath, args, {
  env: { ...process.env, LLAMA_API_KEY: key },
  stdio: ["ignore", "ignore", "inherit"],
});
const auth = { authorization: `Bearer ${key}` };
let busy = false;

async function runSample() {
  const started = Date.now();
  const response = await globalThis.fetch(`${endpoint}/v1/chat/completions`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({
      model, temperature: 0, seed: 42, max_tokens: 450, response_format: { type: "json_object" },
      messages: [{ role: "system", content: PROMOTION_PROMPT }, { role: "user", content: promotionPromptInput(lines) }],
    }),
    signal: globalThis.AbortSignal.timeout(40000),
  });
  if (!response.ok) throw new Error(`Model server returned HTTP ${response.status}.`);
  const result = await response.json();
  const raw = JSON.parse(result.choices[0].message.content);
  const accepted = parsePromotionCandidates(raw, lines);
  if (!accepted) throw new Error("Model output failed evidence validation.");
  if (evidencePath) await writeFile(evidencePath, JSON.stringify({
    version: 1, model, source: COUPON_REVIEWER_SAMPLE, raw, accepted,
    localFindings: auditPromotions(lines), modelFindings: auditPromotions(lines, accepted),
    elapsedMs: Date.now() - started,
  }, null, 2) + "\n");
  return raw;
}

const server = createServer((request, response) => {
  if (request.headers.host !== `${host}:18766`) return response.writeHead(403).end();
  if (request.method === "GET" && request.url === "/") {
    return response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
  }
  if (recorder && request.method === "GET" && request.url === "/record") {
    return response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(recorder);
  }
  if (request.method !== "POST" || request.url !== "/api/sample") return response.writeHead(404).end();
  if (request.headers.origin !== viewer) return response.writeHead(403).end();
  if (busy) return response.writeHead(429).end();
  busy = true;
  runSample().then((result) => response.writeHead(200, {
    "content-type": "application/json", "cache-control": "no-store",
  }).end(JSON.stringify(result))).catch((error) => {
    console.error(error.message);
    response.writeHead(503).end();
  }).finally(() => { busy = false; });
});
runner.once("error", (error) => { console.error(error.message); process.exit(1); });
runner.once("exit", (code) => { server.close(); process.exitCode = code ?? 1; });
server.on("error", (error) => { console.error(error.message); runner.kill(); });
server.listen(18766, host, () => console.log(`Local reviewer: ${viewer}`));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => { server.close(); runner.kill(); });
}

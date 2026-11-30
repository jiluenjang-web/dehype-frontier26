import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { build } from "vite";

const source = "extension/src/sidepanel";
const markup = await readFile(`${source}/index.html`, "utf8");
const css = await readFile(`${source}/sidepanel.css`, "utf8");
const document = new JSDOM(markup).window.document;
const section = document.querySelector('[data-view="audit"]');
if (!section) throw new Error("Promotion check section is missing.");
section.removeAttribute("hidden");
section.querySelector(".back-button")?.remove();
section.querySelector('[value="live"]')?.remove();
section.querySelector('[value="paste"]')?.setAttribute("selected", "");
section.querySelector("#audit-ai")?.closest("label")?.setAttribute("hidden", "");
section.querySelector(".intro").textContent =
  "Paste an offer or select a sample. This offline preview uses local checks; the full extension also supports your configured AI provider and live Temu pages.";

const result = await build({
  configFile: false,
  publicDir: false,
  build: { write: false, lib: { entry: resolve(source, "reviewer.ts"), name: "DehypeReviewer", formats: ["iife"] } },
});
const output = (Array.isArray(result) ? result[0] : result).output;
const script = output.find((asset) => asset.type === "chunk" && asset.isEntry);
if (!script) throw new Error("Reviewer script was not emitted.");
const safeScript = script.code.replace(/<\/script/gi, "<\\/script");
await mkdir("dist", { recursive: true });
await writeFile("dist/reviewer.html", `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dehype · Try Promotion Check</title>
<style>${css}
  body { min-width:0; }
  .review-shell { max-width:680px; margin-inline:auto; }
  .review-header { padding:1rem 1.5rem; border-bottom:1px solid var(--line); font-weight:700; }
  #audit-paste-note { margin-top:.45rem; color:var(--muted); }
</style></head><body>
<header class="review-header">Dehype</header><main class="review-shell">${section.outerHTML}</main>
<script>${safeScript}</script></body></html>
`);

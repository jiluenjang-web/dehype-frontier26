import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import process from "node:process";
import { setTimeout } from "node:timers/promises";
import { URL } from "node:url";
import { JSDOM } from "jsdom";

const { window } = new JSDOM(readFileSync(new URL("../dist/reviewer.html", import.meta.url), "utf8"), {
  runScripts: "dangerously",
  url: "https://reviewer.example",
});
const document = window.document;
const get = (id) => document.getElementById(id);
const source = get("audit-source");
source.value = "nuancedCoupon";
source.dispatchEvent(new window.Event("change"));
get("audit-run").click();
const local = document.querySelector(".audit-verdict").textContent;
get("audit-example").click();
get("audit-run").click();
await setTimeout(0);
const example = document.querySelector(".audit-verdict").textContent;
const claim = document.querySelector(".audit-card h2").textContent;
const terms = [...document.querySelectorAll(".audit-terms > *")].map((node) => node.textContent);
const method = get("audit-status").textContent;
let report;
window.URL.createObjectURL = (blob) => {
  report = new Promise((resolve, reject) => {
    const reader = new window.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(blob);
  });
  return "blob:demo";
};
window.URL.revokeObjectURL = () => {};
let filename;
window.HTMLAnchorElement.prototype.click = function () {
  filename = this.download;
};
get("audit-download").click();
assert.equal(local, "Insufficient evidence");
assert.equal(example, "Conditions apply");
assert.equal(filename, "dehype-promotion-check.txt");
const reportText = await report;
if (process.argv.includes("--recorded")) {
  assert.match(method, /recorded on-device response/);
  assert.match(reportText, /Minimum spend\nbaskets totaling \$80 or more/);
  assert.match(reportText, /Recorded Qwen: Conditions apply/);
} else {
  assert.match(reportText, /Minimum spend\n\$80 or more/);
}
console.log(JSON.stringify({ local, example, claim, terms, method, filename }));
window.close();

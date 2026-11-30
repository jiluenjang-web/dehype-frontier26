import { bindPromotionAudit } from "./promotionAudit.js";

const liveModel = document.querySelector('meta[name="dehype-local-qwen"]') !== null &&
  location.hostname === "127.0.0.1";
const recorded = document.querySelector<HTMLScriptElement>("#audit-recorded-response");
if (liveModel || recorded) {
  const label = document.querySelector("#audit-example-controls span");
  if (label) label.textContent = liveModel
    ? "Run Qwen2.5 1.5B on this computer and compare results."
    : "Replay a recorded Qwen2.5 1.5B response and compare results.";
  const source = document.querySelector<HTMLSelectElement>("#audit-source");
  if (source) source.value = "nuancedCoupon";
}
bindPromotionAudit(liveModel || recorded ? {
  method: liveModel ? "Qwen2.5 1.5B · live on-device inference" : "Qwen2.5 1.5B · recorded on-device response",
  label: liveModel ? "Live Qwen" : "Recorded Qwen",
  pending: liveModel ? "Running Qwen2.5 1.5B on this computer…" : "Validating the recorded Qwen response…",
  load: async () => {
    if (recorded) return JSON.parse(recorded.textContent ?? "");
    const response = await fetch("/api/sample", { method: "POST", redirect: "error" });
    if (!response.ok) throw new Error("Local model unavailable.");
    return response.json();
  },
} : undefined);
document.querySelector("#audit-source")?.dispatchEvent(new Event("change"));

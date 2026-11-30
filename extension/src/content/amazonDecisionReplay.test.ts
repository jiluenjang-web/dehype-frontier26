// @vitest-environment-options {"url":"https://www.amazon.com/dp/B0DPXYBWPD"}
import { expect, it, vi } from "vitest";
import { createTaiwanReplayAdapter } from "../adapters/taiwanReplayAdapter";
import type { DecisionEvent } from "../shared/decisionReplay";
import { DecisionReplayRecorder } from "./decisionReplayRecorder";

it("does not record an Amazon swatch preview as a variant change", () => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  document.body.innerHTML = `<main id="dp"><h1 id="productTitle">Insulated Bottle</h1>
    <div id="inline-twister-row-color_name"><span class="inline-twister-dim-title-value">Camo</span>
      <div class="inline-twister-swatch"><input role="radio" aria-checked="true"><img class="swatch-image" alt="Camo"></div>
      <div class="inline-twister-swatch"><input role="radio" aria-checked="false"><img class="swatch-image" alt="Black"></div>
    </div>
    <form id="addToCart"><span id="price_inside_buybox">TWD791.41</span></form></main>`;
  const events: DecisionEvent[] = [];
  let now = 1000;
  const recorder = new DecisionReplayRecorder({ document, adapter: createTaiwanReplayAdapter("amazon"),
    now: () => now, sendEvent: (event) => events.push(event) });
  try {
    recorder.start();
    now = 1500;
    document.querySelector(".inline-twister-dim-title-value")!.textContent = "Black";
    recorder.refresh();
    vi.advanceTimersByTime(900);
    now = 2000;
    recorder.refresh();
    now = 2500;
    recorder.stop();

    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ id: events[0]?.id, action: "PRODUCT_VIEW", durationMs: 1500,
      product: { selectedVariant: "Camo", currentPrice: "TWD 791.41" } });
  } finally {
    recorder.stop();
    visibility.mockRestore();
    vi.useRealTimers();
  }
});

it("records the new ASIN and price together when Amazon changes variants in place", () => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  document.body.innerHTML = `<main id="dp"><h1 id="productTitle">Insulated Bottle</h1>
    <div id="inline-twister-row-color_name"><span class="inline-twister-dim-title-value">Camo</span>
      <div class="inline-twister-swatch"><input id="camo" role="radio" aria-checked="true"><img class="swatch-image" alt="Camo"></div>
      <div class="inline-twister-swatch"><input id="black" role="radio" aria-checked="false"><img class="swatch-image" alt="Black"></div>
    </div>
    <form id="addToCart"><span id="price_inside_buybox">TWD791.41</span></form></main>`;
  const events: DecisionEvent[] = [];
  const recorder = new DecisionReplayRecorder({ document, adapter: createTaiwanReplayAdapter("amazon"),
    sendEvent: (event) => events.push(event) });
  try {
    recorder.start();
    document.querySelector("#camo")!.setAttribute("aria-checked", "false");
    document.querySelector("#black")!.setAttribute("aria-checked", "true");
    document.querySelector(".inline-twister-dim-title-value")!.textContent = "Clay";
    recorder.refresh();
    vi.advanceTimersByTime(300);
    history.replaceState(null, "", "/dp/B0D523L7YN?th=1");
    recorder.refresh();
    expect(events).toHaveLength(1);
    document.querySelector("#price_inside_buybox")!.textContent = "TWD981.09";
    vi.advanceTimersByTime(900);
    expect(events).toHaveLength(4);
    expect(events[1]).toMatchObject({ id: events[0]?.id,
      product: { productId: "amazon:B0DPXYBWPD", selectedVariant: "Camo", currentPrice: "TWD 791.41" } });
    expect(events[3]).toMatchObject({ action: "VARIANT_CHANGE",
      product: { productId: "amazon:B0D523L7YN", selectedVariant: "Black", currentPrice: "TWD 981.09" } });
  } finally {
    recorder.stop();
    history.replaceState(null, "", "/dp/B0DPXYBWPD");
    visibility.mockRestore();
    vi.useRealTimers();
  }
});

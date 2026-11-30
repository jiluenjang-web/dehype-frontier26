# Dehype 2.0 for AI OpenBuild

Dehype helps online shoppers inspect Temu promotion conditions and compare the offer wording with the evidence available to them.

## Contribution history

| Version | Work |
| --- | --- |
| Original Dehype, September 2026, baseline `10cec2f` | Chrome side panel, Temu adapters, Neutralize, saved purchase intent and Need Match, Temu price comparison, Decision Replay, and AI provider settings. The original MIT license and contributor credits are in the repository. |
| Dehype 2.0 for SLAY HACKS, November 30, 2026, through `8789256` | Promotion Check for live Temu pages, pasted offers and synthetic samples. Optional AI extracts offer categories and quotes eligibility conditions. Local checks validate those quotes against the source text and check eligible price pairs and page evidence. This version also includes an offline reviewer page, suggested next checks, and prior evaluations. Developed during the AI OpenBuild calendar window for a separate event and reused here with attribution. |
| AI OpenBuild edition, November 30, 2026 | Per-offer local and AI-assisted verdict comparison on the same snapshot, an offline simulated-response walkthrough that exercises the existing validation path, and a downloadable text report with evidence, verdicts and next checks. Updated installation and remote data-sharing instructions, and aligned CI with the test dependencies' Node.js requirement. Codex assisted with implementation, tests and this documentation. |

## Reviewer walkthrough

1. Run `npm ci`, `npm run build` and `npm run build:reviewer -- docs/openbuild-qwen-sample.json` with Node.js 22.22.2 or later in the Node 22 series. Open `dist/reviewer.html` in Chrome.
2. Select **Sample · Coupon eligibility wording**, enable the recorded Qwen response, and click **Check promotion**.
3. The example input mentions a Brass finish, baskets totaling $80 or more, and accounts placing their inaugural order. The recorded real model response proposes exact spans for variant, minimum spend and customer eligibility. The local result is **Insufficient evidence**. With the validated recorded response, the result is **Conditions apply**.
4. Click **Download report (.txt)** to save the visible findings and their analysis method. The export can include the product title, variant and supplied wording, so review it before sharing.
5. For a live-model demonstration, load `dist/` as an unpacked Chrome extension and select OpenAI, Gemini or Claude with your own model and API key. Use the same sample with simulated mode disabled, opt in to send the offer phrase, and record the actual model name and observed output for Devpost.

The hosted reviewer replays the [recorded local response](openbuild-qwen-sample.json) for this fixed synthetic coupon. It makes no model call. The standalone build without the JSON argument retains the labeled hand-authored example. Tests cover failure with local fallback and rejection of unsupported quotes. The extension cannot verify account eligibility, final checkout totals, or historic prices.

For a live run, build the default reviewer with `npm run build:reviewer` and run
`node scripts/serve-live-reviewer.mjs /path/to/llama-server /path/to/qwen.gguf`.
Open `http://127.0.0.1:18766/` and choose the on-device Qwen option. The local
demo uses the shared prompt and validator, and sends only the built-in synthetic
coupon to the loopback model. Use the Qwen2.5-1.5B-Instruct Q4_K_M weights
described in [the evaluation notes](promotion-evaluation.md).

The [38-second captured run](https://youtu.be/8PoRr2P4Q3k) used Qwen2.5-1.5B-Instruct Q4_K_M via llama.cpp,
returned three accepted quotes, and changed the verdict from insufficient
to conditional. An earlier local run missed the customer eligibility term.
The Chrome recording shows the same coupon, local and Qwen verdicts, and the
actual downloaded report. It does not exercise the live Temu content script
or the extension's remote-provider APIs.

A public Temu vacuum listing supplied a regression case for standard shipping with an order minimum. The sanitized test checks that the posted delivery fee is distinct from the minimum spend and verifies the comparison and text export using a simulated provider response.

Stack: TypeScript, Chrome Manifest V3, Vite, Vitest, and JSDOM. The walkthrough uses a bundled synthetic sample. Prior evaluations are linked from the README. Report generation runs locally.

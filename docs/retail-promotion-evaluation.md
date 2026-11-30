# Retail promotion excerpt evaluation

On November 30, 2026, we ran five newly selected excerpts from the public
Target and Best Buy Canada pages listed in [the case file](retail-promotion-cases.json).
Each excerpt was pasted into the same audit code with local rules alone and
with the output from a local Qwen2.5-1.5B-Instruct Q4_K_M model. The cases
were selected and labeled before the run. The model did not receive the labels.

The Target shipping example shows the difference. Local rules identified free
shipping but returned **Insufficient evidence**. The Qwen-assisted run
returned **Conditions apply** and extracted a minimum spend, quoting the words
“spend $35” from the pasted headline. Dehype's validator checked that the quote
appeared in the supplied text.

| Mode | Correct offer statuses | Conditions found | Mislabeled conditions | Missed conditions |
| --- | ---: | ---: | ---: | ---: |
| Local rules | 3 / 5 | 0 / 5 | 0 | 5 |
| Local rules + Qwen with validation and fallback | 4 / 5 | 2 / 5 | 2 | 3 |

The rules-only mode presents evidence and statuses but does not populate
structured condition fields. A correct status requires both the expected
offer type and status. A condition hit requires the intended field and an
exact quote that covers its label. Some additional terms in the offer pages,
such as tax calculation and delivery exceptions, are recorded as context and
are outside this scoring schema.

The model assigned a shipping-spend phrase to the product variant field in
both Best Buy excerpts. The phrase was present in the source, so exact-quote
validation alone did not catch the semantic error. The model response for the
Target Circle discount was rejected, and the check fell back to local rules.

This is a small pasted-text evaluation of retailer wording. It does not
exercise automatic capture on Target or Best Buy or confirm checkout eligibility.
The live Temu extension demonstration and the earlier eight synthetic cases
are separate evidence. [Per-case outputs](retail-promotion-results.json)

## Reproduce

From the source directory with dependencies installed, run
`npm run evaluate:promotions -- --retail` for the rules-only results.
For the AI-assisted run, launch llama.cpp on loopback as described in the
[synthetic evaluation setup](promotion-evaluation.md), then run:

```sh
npm run evaluate:promotions -- --retail \
  http://127.0.0.1:18765/v1/chat/completions \
  Qwen2.5-1.5B-Instruct-Q4_K_M docs/retail-promotion-results.json
```

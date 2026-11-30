# Promotion Check classification follow-up

## Regression

We reran the original five retail excerpts with Qwen2.5-1.5B-Instruct Q4_K_M.
Both Best Buy quotes that had been assigned to product variant were correctly
classified as minimum spend. On the five original excerpts, the number of
correct statuses stayed at 4/5. Correctly extracted conditions rose from 2/5 to
4/5, and mislabeled structured conditions fell from two to zero. The Target
Circle eligibility condition was still missed.

## Five new retail excerpts

We labeled five public excerpts before running them through the updated code.
[Case labels and retailer sources](retail-promotion-followup-cases.json) and
[case-level outputs](retail-promotion-followup-results.json) include the inputs,
raw model responses, accepted evidence, and per-case scores.

| Mode | Correct statuses | Structured conditions found | Mislabeled typed conditions | Missed conditions |
| --- | ---: | ---: | ---: | ---: |
| Local rules | 3/5 | 0/5 | 0 | 5 |
| Local rules + Qwen with validation and fallback | 5/5 | 2/5 | 0 | 3 |

The assisted run correctly extracted the LEGO minimum spend and the REI socks
product restriction. It missed IKEA's delivery minimum, Sephora's membership
restriction, and the REI coupon membership restriction. Those three model
responses contained invalid minimum-spend fields and fell back to the local
rules. The fallback recognized that the offers were conditional, but it did
not extract those three conditions into structured fields.

This small development test uses pasted public text and tests only the labeled
fields. It does not exercise automatic retailer capture or actual checkout
eligibility. A condition shown as unclear is counted as a missed structured
label, and it cannot independently upgrade the verdict.

## Reproduce

Use the loopback llama.cpp configuration in
[the initial evaluation](promotion-evaluation.md). With dependencies installed
from the repository root, run:

```sh
npm run evaluate:promotions -- --retail-followup \
  http://127.0.0.1:18765/v1/chat/completions \
  Qwen2.5-1.5B-Instruct-Q4_K_M docs/retail-promotion-followup-results.json
```

Omit the endpoint and model to run the local rules alone.

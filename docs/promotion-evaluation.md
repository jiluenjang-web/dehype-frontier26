# Promotion check evaluation

The evaluation uses eight labeled, synthetic excerpts, including an
unrelated product specification, a savings amount that is not a spending
threshold, an item-specific shipping statement, and an offer written in
Traditional Chinese. The cases exercise nine labeled variant, spend, or
customer restrictions.

Both modes receive identical excerpts. The local rules classify known
phrases and assign an evidence status but do not produce typed condition
fields. In AI-assisted mode the same rules also receive the accepted model
output. JSON, source references, and exact quotes are validated with the
extension's production parser. The model is not given the expected answers.

- **Status match** requires the expected offer type and status, with no
  unexpected offer type, or no offer when none was expected.
- **Condition hit** requires the expected offer type, field and a verbatim
  quote covering the labeled phrase.
- **Wrong and missed** count returned condition fields without a match and
  labeled conditions without a matching result. Rejected responses use local
  rules for that excerpt.

## Reproduce

Run `npm run evaluate:promotions` for the local rules. To run both modes, start
[llama.cpp](https://github.com/ggml-org/llama.cpp) with
[Qwen2.5-1.5B-Instruct-Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/blob/main/qwen2.5-1.5b-instruct-q4_k_m.gguf)
and bind it only to the loopback address. From the repository root:

```sh
llama-server -m MODEL.gguf --host 127.0.0.1 --port 18765 --no-webui \
  --alias Qwen2.5-1.5B-Instruct-Q4_K_M -c 3072 -ngl 0 -t 6
npm run evaluate:promotions -- http://127.0.0.1:18765/v1/chat/completions \
  Qwen2.5-1.5B-Instruct-Q4_K_M
```

This is a small development evaluation. Its results do not establish general
accuracy, live retailer coverage, or measured purchasing outcomes. It
exercises the same prompt and validator used by the extension, through a local
model. It does not test the configured cloud providers.

## Measured results

Run on November 30, 2026 with Qwen2.5-1.5B-Instruct Q4_K_M and llama.cpp
build b12856. Temperature was zero and seed was 42.

| Mode | Correct statuses | Conditions found | Wrong conditions shown | Missed conditions |
| --- | ---: | ---: | ---: | ---: |
| Local rules | 6 / 8 | 0 / 9 | 0 | 9 |
| AI-assisted with validation and fallback | 8 / 8 | 5 / 9 | 0 | 4 |

Only three of eight raw model responses passed validation. The remaining
responses used the local fallback, including an empty object for an unrelated
specification. The model found the finish and spending threshold on the brass
coupon example but omitted its first-order restriction. On the first
development run it also mislabeled the discount headline and “this coupon”
as product variants. Those cases led to a validator correction before the
reported rerun. This is a regression check on synthetic cases, not a holdout
accuracy estimate.

See [the case-level model outputs](promotion-evaluation-results.json) for
what the model returned and how each response was scored.

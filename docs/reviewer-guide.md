# Dehype reviewer guide

## Try without installing anything

1. Extract the reviewer kit and open `reviewer.html` in Chrome.
2. Paste one public offer with its conditions on one line, or select an
   included synthetic example.
3. Run **Check promotion**. The card shows the source wording and what the
   available evidence can support.

Example you can paste:

```text
Save $10 with this coupon. Coupon valid for new customers on orders over $80.
```

The standalone page uses local rules. It does not send pasted wording off the
device or authenticate whether the wording came from a genuine checkout.

## Run the full extension

1. Extract `Dehype-Chrome.zip`.
2. Open `chrome://extensions`, turn on **Developer mode**, and point **Load
   unpacked** at the folder containing `manifest.json`.
3. Open **Dehype · SLAY HACKS** (version 0.0.3) and choose **Promotion check**.
   If the product page was open before the extension was installed or
   reloaded, refresh that product tab once.
4. Run a sample, paste an offer, or try a supported Temu product page. If the
   live DOM is unavailable, the pasted text workflow remains usable.
5. Optional AI mode is available from the full extension. Configure a supported
   provider in **AI settings**, then consent on the audit screen for that run.

Watch `Dehype-Submission-Demo.mp4` for a narrated walkthrough of the
reviewer experience and a summary of the local-model evaluation.
The product screens show local mode. The evaluation slide describes a
separate run of the real model. Raw model outputs are in
`promotion-evaluation-results.json`.

## Submission handoff

- Submit the Devpost draft with the actual participant names and roles.
- Confirm the organizer accepts the disclosed, pre-event Dehype baseline.
- Share the review package using an access link you control. From a signed-out
  browser, verify the reviewer can open the demo, source and screenshots.
- Report live retailer and AI-provider test coverage separately from the
  synthetic benchmark.

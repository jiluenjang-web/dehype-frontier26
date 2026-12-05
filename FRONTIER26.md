# Dehype for FRONTIER//26 — SHIP

Dehype is a Chrome extension that helps online shoppers review product facts and promotion terms before deciding whether to buy. It can present a neutral product view, compare products, check shopping requirements, and explain what evidence supports an offer.

## Existing work used as a starting point

- The [original Dehype project](https://github.com/ilsao/Dehype/tree/10cec2fe402eac25027ee9dd1224d6e57294c066) was a team project. The project README documents the original contributors and their roles. The original license and attribution are retained in this repository.
- The redesign used for this entry is the [December 1, 2026 baseline](https://github.com/jiluenjang-web/dehype2.0-redesign/commit/fa7e067c543b8c0773c0eba321ec2a29becec916). The six-retailer support, Promotion Check, AI comparison and report export, Decision Replay, and existing reviewer experience were already present in that baseline.

## Work completed during FRONTIER//26

On December 5, 2026 (Taipei time), the existing redesign was integrated into a separate competition repository with its original Git history. This disclosure was added to document what the entry inherits. Codex assisted with repository integration and documentation.

The competition version adds a **Before and after** panel to the existing Neutralize workflow. It shows the original and neutralized wording, identifies why each listed item was hidden, softened, or rewritten, and refreshes when the page applies new changes. The existing restore action switches the product back to the original view. The comparison uses the extension's actual page changes and does not send its report to an AI provider.

To try the feature, load the built extension, open a supported product page, and click **Neutralize this page** in the side panel. Inspect the comparison, then click **Restore original page** and confirm that the product listing returns to its original presentation. Codex assisted with the feature and regression tests.

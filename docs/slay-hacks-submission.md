# SLAY HACKS submission draft

**Title** Dehype · Promotion check

**Pitch** A Chrome extension that turns shopping promotions into checkable
claims and shows the product-page text behind each result.

**Problem** Shoppers can see a strong discount or shipping promise without
seeing which variant, order value, or location qualifies.

**What we built** A Temu adapter collects relevant offer phrases and visible
terms. An optional language model classifies discount, coupon and shipping
claims and extracts verbatim variant, spend and eligibility clauses. The
extension validates the quotes and checks whether the selected variant's
displayed price pair supports the advertised discount. Price history and account
eligibility remain unknown. Users choose whether to share offer phrases with
their provider.

**Prior work** The existing MIT-licensed Dehype extension, at commit
`10cec2f`, already contained Neutralize, User Need, price comparison, and
Decision Replay. This entry adds the Promotion check workflow, evidence cards,
provider classification, pasted-text mode, and reproducible sample pages.

## Reviewer access

Start with the standalone `reviewer.html` from the reviewer kit. Double-click
it to try local checks with the included examples or your own pasted offer.
For the full extension, unzip the Chrome package and load its root as an
unpacked extension. AI is optional and requires a supported provider credential
and explicit consent in the extension. The offline reviewer page uses local
rules and makes no external requests.

The adapter was tested on synthetic fixtures. In a signed-in Chrome session,
it also read a 61% discount on a live Temu Canada listing. It reported
insufficient evidence for the discount because it could not link the compared
prices to the selected variant. That session exposed a duplicated badge and a
missed item-shipping label. The fixes were regression-tested against a fixture
that reproduces those symptoms. The corrected build has yet to be verified on
an available live listing. Paste mode remains usable when the offer wording
is available but the product page cannot be read.
See the [reviewer guide](reviewer-guide.md) for installation and sharing steps.

## Evaluation

On eight synthetic offers, the local mode produced six correct statuses. The
AI-assisted mode produced eight correct statuses after validation and
fallback, and recovered five of nine labeled conditions. It still missed four
conditions. The prototype's prompt and validator were exercised with a real
local Qwen model. These are development cases, with no claim of live-site
accuracy or cloud-provider performance.
See the [method, limits, and results](promotion-evaluation.md).

## Demo script and captures

1. Open with a synthetic product promo and point out that the headline alone
   does not show whether the selected item qualifies.
2. Open Promotion check and run the shipping sample. Capture the result and
   the item-specific evidence.
3. Run the coupon sample. Capture the selected variant, minimum order and
   the conditions label.
4. Compare the two discount samples. Show why one lacks evidence and why
   `US$50 → US$24` supports the displayed 52% claim.
5. Run the coupon eligibility sample with AI off, then repeat with a
   configured provider. Show the verbatim variant, minimum-spend and customer
   clauses. Keep credentials out of the frame.

Before submitting, add the actual contributors and their roles, working demo
or video link, screenshots, and a repository link that the judges can access.
Confirm eligibility to reuse the pre-event baseline with the organizer.

## Organizer question

**Subject** SLAY HACKS eligibility for a new feature built on an existing extension

Hi SLAY HACKS team,

We're preparing an entry based on Dehype, a MIT-licensed Chrome extension
whose v1 was completed in September 2026. During the SLAY HACKS development
period we built the Promotion check workflow, including AI extraction of
verbatim promotional conditions, evidence cards and selected-variant discount
checks.

May we submit the new functionality while retaining the existing extension as
a disclosed base? We can include the baseline commit, a description of what
was built during the event, and credits for the original and current work.

Thanks,
The Dehype team

# SLAY HACKS submission draft

**Title** Dehype · Promotion check

**Pitch** A Chrome extension that turns shopping promotions into checkable
claims and shows the product-page text behind each result.

**Problem** Shoppers can see a strong discount or shipping promise without
seeing which variant, order value, or location qualifies.

**What we built** A Temu adapter collects relevant offer phrases and visible
terms. An optional language model classifies the phrases into discount,
coupon, and shipping claims. The extension checks its structured output and
uses local rules to evaluate the evidence. The product page stays untouched
while checking. Users choose whether to share offer phrases with their provider.

**Prior work** The existing MIT-licensed Dehype extension, at commit
`10cec2f`, already contained Neutralize, User Need, price comparison, and
Decision Replay. This entry adds the Promotion check workflow, evidence cards,
provider classification, and reproducible sample pages.

## Demo script and captures

1. Open with a synthetic product promo and point out that the headline alone
   does not show whether the selected item qualifies.
2. Open Promotion check and run the shipping sample. Capture the result and
   the item-specific evidence.
3. Run the coupon sample. Capture the selected variant, minimum order and
   the conditions label.
4. Run the discount sample. Show the missing reference price explanation.
5. With a configured provider, show the explicit opt-in and method label.
   Use synthetic examples. Keep the provider key and settings out of the frame.

Before submitting, add the actual contributors and their roles, working demo
or video link, screenshots, and a repository link that the judges can access.
Confirm eligibility to reuse the pre-event baseline with the organizer.

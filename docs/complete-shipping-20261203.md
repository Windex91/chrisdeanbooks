# Expanded shipping implementation checkpoint — 3 December 2026

Status: **development, not deployed or ready for production**. Supersedes the scope of PR #5. Production remains unchanged.

## Implemented and tested in isolation

- Server-only configuration with immutable D1 versions and a compare-and-swap active version. Additive migration `20261203_shipping.sql`; no stock/order deletion.
- Private admin configuration forms and non-charging quote test endpoint, behind existing Access authentication and CSRF validation.
- Dimension-aware guillotine carton packing with product rotation and disjoint spaces. Compares single-carton-type and mixed candidates; selects cheapest priceable candidate. Heuristic, not a guarantee of mathematically optimal 3D packing.
- Configured carton tare, product/Special Pack weight, domestic 21kg/international 19kg working limits, carrier dimension/girth checks, lower country limits.
- Up to three physical books AU $12.95; bulk carrier pricing with $12.95 floor. Digital exclusions.
- Australia Post PAC adapter (AUTH-KEY secret `AUSPOST_PAC_API_KEY`), timeout, validation, fail-closed errors; verified dated postcode-specific domestic fallback support.
- Official International Standard Table 37 effective 1 September 2026, all 500g brackets to20kg; fixed retail small-parcel prices preserved. Large international prices use 10% allowance and ceiling to whole AUD, never below the last fixed bracket.
- Per-component customs data/rules with expiry, shipment-wide US value limit, separate duties/taxes/processing, absorbed AUD169c clearance per US parcel.
- Missing measured dimensions OR owner-confirmed book-count fit, unsupported customs methods, unverified FX or missing carrier prices refuse the quote. Unknown mailer dimensions cannot be used for domestic cubic-weight pricing or weight-only domestic fallback. No fake production measurements or zero-duty declarations seeded.

## Not yet integrated/completed

- Public checkout still uses the preceding 1.5kg implementation. New engine is used only by the private admin test route; public shopping cart, Checkout and webhook need migration to persisted quote snapshots.
- Postcode-priced Checkout must enforce final address BEFORE capture/payment, not merely reject a paid webhook. Current hosted country-only restriction is insufficient. Evaluate supported Stripe collected shipping address/server-only permissions or embedded address-update flow; preserve discounts and payment methods.
- Real PAC key tests, local postcode validation and current destination-specific limits still needed.
- Owner-confirmed mailer capacities replace per-title thickness requirements; domestic bulk carrier pricing still requires external packed mailer dimensions. Source-backed customs rules remain incomplete.
- Non-US prepaid taxes/fees are not implemented; engine rejects them. US duty rates must be verified per SKU, including publication exemption where applicable; no commercial landed-cost API entitlement assumed.
- Shipping snapshots, per-parcel tracking, actual expense entry, dispatch email notifications and public cart postcode/customs UI remain to wire up.
- Signed/paid webhook replay against versioned shipping snapshot, provider sandbox payments and browser mobile QA remain.
- No database migration has been applied remotely. No paid subscription, real charge, postage purchase or Zonos payment made.

## Required owner inputs (one consolidated request)

1. Dispatch postcode confirmed: **2330** (now the default for new shipping configurations). Existing saved configurations are not overwritten.
2. All titles confirmed 5 × 8 inches (127 × 203.2 mm trim). Beneath Falling Leaves: 484 groundwood pages; Wildborn: 297 groundwood pages; The Glass Tapestry: 220 pages; A Dragon’s Tale: 200 pages. Books manufactured in Sydney, Australia. Owner explicitly waived book thickness on 4 December and confirmed capacity: 1 book per small mailer, 2 per medium, up to 4 per large. The new planner accepts this count-based fit without fabricating dimensions.
3. Owner-confirmed small/medium/large mailer capacities are implemented with the existing 100g packaging allowance per parcel, plus 100g per Special Pack. Larger baskets can be allocated over multiple mailers in development. For carrier-priced domestic orders, packed external mailer dimensions remain necessary because PAC requires them; book thickness is not required. Cartons are optional future alternatives. Still required where applicable: usable internal dimensions, packed external dimensions, empty weight including protection and approximate packaging cost. For Special Packs, assembled dimensions with contents/protection.
4. Read-only Cloudflare dashboard check on 4 December (Sydney) confirmed `AUSPOST_PAC_API_KEY` exists as a Secret in both Production and Preview. Secret values were not inspected. A successful authenticated carrier quote still needs verification. Never post the key in chat. No arbitrary domestic fallback prices can replace missing postcode routes.
5. Special Pack component materials, manufacture countries, declared-value allocation and Zonos classifications/assessments; these can remain unavailable for affected destinations while ordinary paperbacks are configured.
6. Zonos Item Quoter assessment for each paperback and any taxable components, including current postal duty/processing breakdown and confirmation whether the 10% fee applies to the $1.69 clearance itself.

## Sources

- https://auspost.com.au/content/dam/auspost_corp/media/documents/australia-post-rates-determination.pdf (Table37)
- https://auspost.com.au/personal/sending/sending-guidelines/size-weight-guidelines
- https://developers.auspost.com.au/apis/pac/reference/postage-parcel-domestic-calculate
- https://developers.auspost.com.au/apis/pac/reference/postage-parcel-international-calculate
- https://zonos.com/docs/postal/tools-for-shippers/dashboard-lite/verified-account
- https://zonos.com/docs/postal/shipping-via-posts/zonos-and-australia-post/verified-accounts/what-you-can-do
- https://content.govdelivery.com/accounts/USDHSCBP/bulletins/421d887 (publication exemption; do not apply blanket Australia12.5% tariff)

Tests use synthetic measurements/rates strictly inside test fixtures; passing these is not a claim of live carrier, customs, payment or email verification.

## Checkout integration checkpoint — 4 December 2026

New shipping engine is gated behind SHIPPING_ENGINE_V2=true; production remains unchanged. Delivery address is collected before quoting and passed server-side to PaymentIntent shipping, with no second editable Checkout shipping address. Shipping snapshots are persisted before redirect and checked before fulfilment. Public assets updated with a new script version.

Validation: 131 automated tests passed; Wrangler Pages Functions build passed. Real Stripe sandbox hosted Checkout test completed using a Stripe test card: AUD17.99 goods + AUD12.95 shipping = AUD30.94. Session cs_test_b06lqyd5XMy0gmHC9wEWL8opWjIhZxQsW3GgC2ewBMm7iIWGlQeTCAdZRY is complete/paid; PaymentIntent succeeded and retained the server-supplied AU delivery address. Promotion field and card/Klarna/Zip choices were displayed; only card was exercised. No real charge, website inventory adjustment or customer fulfilment was triggered by that standalone provider test.

Still required before production activation: preview migration/configuration and complete deployed end-to-end checkout/webhook/email tests; real PAC quotes; verified SKU customs/US tariff and Zonos configuration; packed external dimensions for domestic PAC-priced mailers (book thickness is not required). Default customs arrays remain empty and must not be mistaken for verified zero-duty declarations. Existing feature flag must remain disabled until those checks succeed.

## Mailer and preview checkpoint — 5 December 2026

Owner supplied small 8 × 11 inches, medium 11 × 14 inches, large 14 × 22 inches; maximum packed depth 2.5 inches. Default exterior dimensions now round upward to 204 × 280 × 64 mm, 280 × 356 × 64 mm and 356 × 559 × 64 mm. This conservative depth can increase cubic-weight postage; no individual book thickness is invented. Capacity remains 1/2/4 books.

132 automated tests pass. Preview D1 shipping migration applied; Preview SITE_URL points to the complete-automated-shipping branch and SHIPPING_ENGINE_V2 is enabled there only. Preview bag visually verified: one Wildborn AUD17.99 plus AUD12.95 postage totals AUD30.94, with address fields required. Production unchanged. Actual PAC quotes, verified customs configuration and deployed webhook/email validation remain outstanding.

## Verification 5 December 2026 (deployment still pending)
- Preview carrier request fixed: Cloudflare Workers supports `redirect: manual`, not `error`. Four Wildborn paperbacks to AU 2000 now visibly quote AUD 24.45.
- All four paperbacks checked individually in authenticated Zonos Item Quoter. AU origin, AUD retail price, US destination: high confidence HTS 4901.99.0075; duty-exempt general rate, AUD 0.
- Owner confirmed all Special Pack components are manufactured in Australia. Each complete pack checked separately in Zonos with the full contents (novel, signed cover card/message, bookmark, original hand-drawn character artwork, gift wrapping). Both returned high confidence 4901.99.0075, printed paperback book set, AUD 0 duty. This is an estimate, not a binding customs ruling. Recheck classifications if contents change. Review date 4 January 2027; expired rules block US checkout until updated.
- Zonos account has Australia Post identifier and billing method configured; Dashboard Lite fee AUD 1.69 plus 10% of applicable duties/taxes/fees. No labels bought and no real payment processed. US clearance fee is absorbed per parcel.
- RBA daily AUD/USD feed used only for US goods-value ceiling; refresh hourly, reject observations over seven days old or future dates, retain only fresh fallback. Initial observation 4 December 2026 16:50 +11, 0.6604 USD per AUD. Official feed https://www.rba.gov.au/rss/rss-cb-exchange-rates.xml.
- Non-US prepaid duties remain unsupported: GB/DE/DK/SE disabled explicitly. Canada and other supported recipient-pays destinations use recipient-paid customs. Zonos guidance: https://zonos.com/docs/postal/shipping-via-posts/zonos-and-australia-post/verified-accounts/what-you-can-do.
- At dispatch use the linked MyPost Business/Zonos account, correct declarations/HS/origin, and scan its QR at post-office lodgement. The checkout does not purchase postage labels. Follow Zonos/Australia Post declaration requirements; do not mark commercial orders as gifts.

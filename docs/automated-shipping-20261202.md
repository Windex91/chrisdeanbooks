# Automated international shipping — 2 December 2026

## Configuration
- `lib/shipping-config.js`: AUD cents, inclusive gram brackets, physical SKU weights, packaging allowances, country disable reasons.
- `lib/shipping-countries.js`: existing explicit Australia Post parcel-zone mapping. Zones follow postal pricing, not geography (e.g. Brazil is zone 4, Latvia zone 5).
- `lib/shipping-destinations.js`: explicit International Standard service availability reviewed 2 December. Unknown countries fail closed.
- On future price/weight/zone changes, retain an immutable verifier for existing Checkout sessions before changing the version. `shipping-legacy.js` preserves the pre-deployment contract.

| Zone | ≤500g | ≤1kg | ≤1.5kg |
|---|---:|---:|---:|
| New Zealand | 25 | 34 | 41 |
| Asia Pacific | 30 | 44 | 57 |
| USA & Canada | 34 | 49 | 63 |
| UK & Europe / postal zone 4 | 40 | 55 | 70 |
| Rest of World | 49 | 68 | 87 |

These are owner-specified selling prices, not verified current carrier quotes or guaranteed profit margins. Australia remains AUD12.95 per physical order. Digital-only postage is zero. Weights are paperback × quantity +100g/order +100g/Special Pack. Dragon paperback remains 300g. Orders over 1500g are blocked internationally; add explicit brackets and region prices together to extend support. No guessed maximum bracket or live carrier API is used.

## Security and fulfilment
Browser sends SKUs, quantities, destination and preorder delivery choice only. Quote and Checkout independently use server calculations. Stripe allows only the priced delivery country. Signed paid webhook verifies address, weight, zone, amount and plan before inventory settlement. Failed/expired sessions release reservations without paid records. Existing reservation, refund, discount and download logic remains intact.

Shipping JSON stores full address plus country, region/zone, grams, charged cents and rate version. Existing D1 JSON columns and payment totals are reused; no migration or stock changes. Customer/author emails and admin orders show the shipping details. Inventory pools and all product prices are unchanged.

## Operational limits
- US and territories disabled pending verified prepaid-duty arrangements; Germany disabled because the reviewed customs table requires sender-paid charges.
- Suspended/unavailable International Standard destinations are disabled; refresh the explicit list as services change. Andorra, Monaco and British Indian Ocean Territory are unconfirmed in the guide and remain disabled.
- International mixed preorders ship together; separate international dispatches remain unsupported. Australian split shipping remains AUD19.43.
- Rates do not buy labels or automate customs declarations. Sender still packs appropriately and supplies accurate HS codes, manufacturing origin, item values and required product identifiers at lodgement. Receiver-paid import fees are disclosed where applicable.
- Packaging weight is the owner's estimate; this calculator does not assert a particular mailer fits or calculate parcel dimensions. No new merchandise with an unknown weight can pass checkout.

Sources reviewed:
https://auspost.com.au/personal/sending/delivery-speeds-and-coverage/international-delivery-times
https://auspost.com.au/disruptions-and-updates/international-service-updates
https://auspost.com.au/disruptions-and-updates/international-service-updates/us-tariffs
https://auspost.com.au/disruptions-and-updates/international-service-updates/global-customs-imports

## Validation so far
93 Node tests pass, including all five zones, inclusive weight boundaries, quantity changes, tampering, address mismatch rejection, real SQLite order/stock writes, signed webhook handling, email payloads, expiry/failure, refunds, legacy sessions and preorder safeguards. External Stripe/Resend transports are mocked in these tests; they are not evidence of a deployed sandbox payment. Cloudflare Functions bundle compiles. Deployed sandbox and production verification must be recorded separately before claiming live completion.

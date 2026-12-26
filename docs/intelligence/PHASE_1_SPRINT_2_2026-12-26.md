# Phase 1 — Sprint 2 (2026-12-26)

Status: IN PROGRESS; no final project acceptance.

## Verified progress

- PostgreSQL concurrency accepted from Sprint 1; **not rerun**.
- Workspace access now has independent OWNER/MANAGER/CASHIER tests, plus separate default-enabled OWNER/MANAGER deep assistant tests. No hidden environment flag excludes the former deep checks.
- Root timeout: fixture kept a cash session open, so accounting transition button was correctly disabled. A request listener with no timeout waited for an impossible POST. Test fixture closes its own synthetic session, asserts button enabled, and bounds navigation/action/request waits. Three access shards passed in 57.4 seconds, not ten minutes.
- All **208** denial combinations retained: anonymous 13; five invalid session states × three roles × 13. Stale already-open form POST checks no accounting transition; financial before/after snapshots retained.
- Additional access checks: Intelligence Center tabs/query retention/cashier fallback; exact own/foreign customer and purchase-product search; real NextAuth callback POST; campaign quote 2 × 12.50 − 1.00 = **24.00**, foreign product rejected.
- The skipped migration compatibility test was excluded by the `PostgreSQL` name filter, not disabled. Separate safe PostgreSQL run: **1 passed**. Filtered-out tests in targeted runs are not new acceptance skips.
- Five new PostgreSQL finance regressions: **5 passed**. Negative customer/supplier payment rejection; customer 340 advance +7 with trade −10 unchanged; supplier 159 advance +7 and bank −7 with trade −10 unchanged; customer/supplier new return credit 10 classified separately from pre-existing −5. Supplier classification is explicitly **helper-level**, not end-to-end supplier-return acceptance.

## Functional vs route acceptance

### Resumed validation

- Actual supplier-return regression **1/1 passed**: fully paid purchase72.00; consistent synthetic legacy balance−5.00 introduced before the real return; return14.40 classified separately; supplier remains−5.00, stock18.000/value90.00, bank−72.00, trade/stock/journal differences0.00; replay creates no duplicates. This closes the former helper-only gap for this specific supplier-return case, not every financial workflow.
- Staff functional browser test **1/1 passed in 19.0 seconds**: create cashier/manager, invalid/duplicate rejection, exact role/active/authVersion updates, revoked session rejected, reactivated cashier login and API role, new manager permissions, OWNER/foreign ID mutation rejection, exact audit trail.
- Actual customer-return regression **1/1 passed**: real CREDIT sale12.50 and full CASH collection, consistent historical−5.00 before return, full CREDIT return creates only RETURN329=12.50; customer remains−5.00, stock10/value70, cash12.50 unchanged by return. Exact net10.42/VAT2.08/cost7.00 journals, reconciliation and replay checked.
- Negative-balance payment rejection extended to both customer channels (CASH/CARD) and all four supplier channels (CASH/BANK_TRANSFER/DEBIT_CARD/CREDIT_CARD): targeted test **1/1 passed**, zero new ledger/cash/journal writes across six attempts.
- Backup status robustness fixed: valid JSON null/incomplete/bad-date/negative-size manifests are skipped rather than dereferenced. Writer-compatible metadata retained. New unit **1/1**, OWNER browser **1/1 (8.6s)** passed using guarded harness temp directory only; counts0/0→2/1, unverified restore label, sanitized failure and back link checked. No real archive read or restore drill performed.
- Resumed quality gates: TypeScript, targeted ESLint, production Turbopack build passed; deployment trace gate found no private files in69 manifests. Concurrency baseline was not rerun.

The [main matrix](./ACCEPTANCE_MATRIX.md) enumerates all **45 pages** and **18 handler routes / 19 methods**. Opening pages/HTTP 200 is only the route gate. No new full-page COMPLETE claim is made before all controls finish.

- Route gate: **45/45 page patterns exercised**, including 35 direct authenticated pages, 3 intentional redirects and 7 public pages. Three role shards cover the authenticated routes. This is not functional acceptance.
- Full functional page gate: **14/45 current page-control audits complete** (categories, offline fallback, cash plan, staff, local backup status, product creation, product edit, product stock, product profile, packages, supplier-price comparison, products list, bulk pricing, customer directory), remaining pages PARTIAL/PENDING. Assistant deep checks passed but remaining analysis modes still PARTIAL. Access45/45 and handler authorization18/18 do not imply functional completion.
- Product creation expanded browser regression passed: exact prices/VAT/KG quantities/category/barcode persistence; internal barcode generation, anchors, invalid input, duplicate barcode, foreign category, duplicate-name rejection/explicit confirmation, existing product stock/profile links and back/cancel. Dirty-form navigation confirmation is explicitly accepted in the test; no application guard was weakened.
- Backup failure metadata now skips malformed/null/invalid-date entries individually, retaining other valid failures. Metadata unit tests **2/2 passed** and OWNER backup browser rerun **1/1 passed (4.8s)**. No real restore claim.
- Independent review found pre-validation history limits could hide older valid metadata behind corrupt newer files. Both limits now count valid records; targeted regressions **2/2 passed**, independent re-review found no remaining issue. Final production build, TypeScript, targeted ESLint and deployment trace check (69 manifests) passed after this fix. Product-edit and updated backup browser checks are running next.
- Public page shard: **8/8 passed**. Registration native/server-invalid inputs, verification missing/malformed/query tokens/retry, offline reconnect and price-search controls. Price results are MOCKED at API boundary; successful registration/email delivery, valid/expired/consumed tokens and live provider behavior remain open.
- Handler authorization contract exercised: **18/18 routes / 19/19 methods**. Cookie role/session/tenant checks passed; signed device-status/sealed-sales valid/revoked HTTP checks passed. Full business semantics remain PARTIAL.
- Offline handler functional regression: **1/1 passed in 8.1 seconds**. Seller differs from online owner; replay gives one sale/receipt/journal; revoked grant gives REVIEW without sale; ordinary cookie sync rejects foreign store/seller, accepts/replays one sale, final stock 8.000/value 56.00, cash 25.00 in two movements and two journals.
- Cash-plan functional regression: four expense channels persist exact 25.50+10.25+5.00+7.25 = 48.00; only cash creates cash movement −5.00. Planned170.00/spent48.00/remaining122.00 independently checked. Goals, budget updates, fixed/recurring flags, prior-month drafts, history, filters, invalid/foreign categories, break-even and category-vs-total overrun33.00 verified. No missing remaining-total UI feature was invented.

## Findings and changes

- Customer directory final browser **1/1 passed (15.3s)** includes name/phone/email/empty search/clear, actual list links/anchor and foreign hidden customerId edit POST, exact no-write snapshots for both stores. Directory current controls accepted; customer detail remains PARTIAL, no payment/archive/statement acceptance inferred.

- Campaign browser baseline **2/2 passed (14.8s)**: product/category create/edit/toggle and bad scopes/value/minimum/dates; real campaign-offer30−6−1=23, expired-only29 and foreign400. Remaining kinds, binding cap, precedence and adversarial mutation tests are delegated; page not COMPLETE.
- Customer browser **1/1 passed (15.8s)** after duplicate terms-alert fix, exact contact/credit persistence and role/tenant checks. Additional list controls and foreign edit POST now running; customer detail financial/statement/archive flows remain separate open acceptance.

- Stock count workflow evidence: LEGACY **1/1 passed (6.4s)** after fixture/selector fixes, including upper/lower barcode search, line save/version-stale rejection/recount, exact CSV with formula-safe negative value, cancellation without stock writes. ACTIVE **1/1 passed (2.0s)** separately: qty10→12/value50→62/avg5.166667 and exact153 debit12/397 credit12. Both pages remain PARTIAL: missing negative confirmations, list/back controls and per-page scope assertions are explicitly open.
- Customer terms displayed both specific and unrelated generic alerts on creditTerms error. Generic duplicate suppressed for that code only; full customer browser rerun pending. Native day>365 validity is checked before deliberately bypassing it for backend rejection; no validation guard removed.

- Stock-count detail source defect fixed: search lowercased the query but compared raw barcode, making uppercase internal barcodes unfindable even with exact input. Both sides now normalize consistently. Targeted lint/editor check passed; upper/lower-case real browser regression is being prepared, not yet claimed passed.

- Positive payment channels targeted real PostgreSQL regression **1/1 passed (six channels in one test)**: customer CASH/CARD and supplier CASH/BANK_TRANSFER/DEBIT_CARD/CREDIT_CARD; exact ledger−5/channel/balance-after, customer100/108→120 and supplier320→100/102/300.01 journal lines, linked movements, replay count invariance and reconciliation cash0/bank−10/POS5/trade0/journal difference0. Filter excluded167 unrelated tests; accepted concurrency not rerun.
- Hardened payment rerun **1/1 passed**: each journal exactly2 lines with expected accounts and debit/credit totals5.00; audit exactly2 customer/4 supplier events with actor, method/channel, amount5.00 and linked ledger IDs. This closes the noted direct-positive six-channel expectation gap, not every financial edge case.

- Final list/pricing browser **2/2 passed (41.6s)**. List29.5s now covers all columns/persistence, CSV exact selected data, actual row/create/all6 menu/labels/pricing links, combined filters and roles. Pricing8.5s covers all rounding options, negative confirmation/reason with no writes, stale preview,101-product cap and invalid margin100, independent expected12.80→13.00 upward rounding. No timeout increase used.
- Final production build after list role guard and bulk-basis disclosure passed, including69 deployment manifests. TypeScript, targeted lint and source diff checks passed; no production writes.

- Product list **1/1 passed (13.8s)** after source-driven fixture/selector fixes. Real UX issue fixed: CASHIER saw profile/stock links to routes restricted to OWNER/MANAGER; now shows plain product name and no unavailable action links. Server authorization remains unchanged; existing null cost props retained. Independent review found no regression/leak. Full list controls still PARTIAL until actual links/CSV content/all column branches finish.

- Product-edit final browser **1/1 passed (15.3s)** includes unpackaged unit change and retained inventory value. Duplicate-barcode interaction now waits for hydrated textarea before filling and asserts exact submitted field; no server validation changed. Backend scope2/2 remains the separate direct-action evidence. Current controls accepted, not exhaustive HTTP transport coverage.

- Packages and supplier-price final browser checks **2/2 passed (24.5s)**: package6.5 KG create/idempotency/limits/conflicts/toggles/foreign mutation, unchanged stock/base unit; supplier latest/prior exact net costs,25% increase/0.50 saving, scope/date/unit filtering, all existing supplier/back/empty-purchase links and foreign/stale not-found.
- Production build after profile VAT fix passed, including69 deployment manifests. New review flagged different cost bases in bulk pricing versus product profile; weighted-average versus current purchase is intentional, not an arithmetic defect. Do not unify the algorithms. Basis disclosure and full bulk-pricing controls are in the next focused audit.

- Product-profile final logout passed with all earlier price/history/navigation checks **1/1 (15.2s)**. Supplier-price populated comparison **1/1 (3.8s)** passed; empty/foreign route and remaining supplier-link branches added next. Combined run2/2 (23.6s).

- Latest combined product-profile/stock browser suite **3/3 passed (40.4s)**: stock final visible-history and purchase navigation assertions passed. Product-profile defect fixed: gross sale minus net purchase was mislabeled profit; Decimal net-sale VAT exclusion now produces unit profit4.50, margin51.43%, markup105.88%, stock profit56.25 for gross10.50/VAT20/cost4.25/qty12.5. Independent review found no issue. Final profile logout and supplier-price checks are running next; final build after this display calculation change pending.

- Stock browser suite **2/2 passed (22.1s)**, including ACTIVE valued flow (5.1s): opening10/value50; damage2 costs10 (153 credit/689 debit); unchanged count adds no journal; surplus2 at6 costs12 (153 debit/397 credit), final10/value52/average5.20. Insufficient stock rejected, ACTIVE manual stock-in disabled, confirmed-cost input exercised. Final history/navigation assertions still pending before full page acceptance.

- Product-edit browser expanded preview modes (markup25%→5.50, margin30%→6.29), invalid discount, package/profile navigation and synchronized adversarial validation: **1/1 passed (15.6s)** without the earlier test-induced hydration warning.
- Product-edit real PostgreSQL backend scope **2/2 passed**: direct Server Action calls with mocked session/navigation, real auth guard/user lookup; foreign/stale targets preserve full product/inventory/barcode/audit snapshots, CASHIER denied, OWNER/MANAGER own edits succeed. This is not a new HTTP transport test. Target filter excluded165 unrelated tests; accepted concurrency was not rerun.

- Product-stock LEGACY browser **1/1 passed (12.1s)**: exact inventory10→12.5→11.25→9.75, movements/waste audit, zero journals, invalid precision/missing OTHER note/stale-count rejection and foreign-page isolation. Initial stale test tampered hidden expectedQuantity before hydration and was reset by React; wait for hydration before tampering, unchanged application checks. ACTIVE value/journal coverage is delegated next; page remains PARTIAL.

- Latest product-edit browser **1/1 passed (14.9s)**, updated backup browser **1/1 passed (4.6s)**. Edit remains PARTIAL: exact persistence/audit/inventory and package/activation validation pass; foreign/stale GET uses streamed not-found UI + noindex/no edit form rather than assuming HTTP404. Remaining adversarial mutation POST and preview/link branches are not claimed complete. Deliberate pre-hydration minlength removal produced a test-induced hydration warning; synchronize before that tamper in the next edit regression update.

- Fixed independent role fixtures: MANAGER no longer relies on OWNER's earlier StockCount records.
- Restored all former deep assistant checks to default test discovery; updated old labels and closed disclosure interactions without removing financial assertions.
- Fixed real application finding: READ decision persisted but old card remained client-visible. Added targeted page revalidation after assistant decisions/settings. OWNER deep browser regression passed in 47.2 seconds, including persistent READ/SNOOZED/ACCEPTED/DISMISSED and immediate UI effects, settings disable/enable, supplier draft, retained scope and financial checks.
- Category functional test covers CRUD, duplicate/invalid inputs, filters/clear/no-results, statistics, in-use protection, foreign ID tampering, back link and logout. Fixture/strict-locator failures found in initial execution were fixed; rerun passed.

## Open P0/P1 / next exact work

1. Next exact work: product list current controls and bulk-pricing independent values/browser apply/stale guards; cost-basis disclosure added, algorithm unchanged.
2. Assistant revalidation, backup metadata and profile VAT calculation fixes reviewed and tested. No newly proven open P0/P1 in this slice; unexecuted acceptance gates remain open, not assumed safe.
3. Continue remaining handler business semantics (valid/revoked signed-device and foreign payload cases passed).
4. Actual collected-credit customer/supplier negative-balance returns passed; finish remaining positive collection/payment channel combinations and full financial acceptance.
5. Continue remaining page controls; backup/restore, 20,000 products/10 registers, physical device acceptance and safe cleanup remain pending later gates.

No production connection, production migration, push or deploy. Existing local changes preserved. All DB writes use the harness-verified temporary PostgreSQL 18 instance and random test AUTH_SECRET.

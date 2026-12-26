# Intelligence Acceptance Matrix

Status: IN PROGRESS — route access and functional acceptance are separate gates.

The original 19 P0-P3 tasks, 19 business capabilities
and nine Turkish business questions will be mapped
from the original discovery and master requirements.

| ID | Requirement | Status | Code evidence | Test evidence | Remaining gap |
|---|---|---|---|---|---|

Do not mark any requirement COMPLETE without evidence.


## Phase 00 - Baseline acceptance

| Requirement | Status | Evidence |
|---|---|---|
| TypeScript | COMPLETE | tsc --noEmit |
| Unit baseline | COMPLETE | 474 passed |
| Integration baseline | COMPLETE | 152 passed |
| Migration compatibility | COMPLETE | 1 passed |
| Clean migration deployment | COMPLETE | 47 applied |
| Database isolation | COMPLETE | PostgreSQL identity verified |
| Full financial acceptance | PARTIAL | Detailed audit pending |
| Full assistant performance | PARTIAL | Catalog benchmark only |
| Original Antigravity 19-task mapping | BLOCKED | Original source unavailable |
| Final browser acceptance | PARTIAL | Current rerun pending |

Baseline success does not imply final feature acceptance.

## Project-wide Phase 1 matrix (45 page patterns)

`ACCESS` means browser navigation/role checks only. `PARTIAL` is workflow evidence, not full acceptance. `PENDING` is not executed or not yet reconciled. A page is COMPLETE only after all current controls, validation, mutations, independent financial values, role/tenant boundaries and purpose are verified.

| Page pattern | Route access | Full functional acceptance | Evidence / next control audit |
|---|---|---|---|
| / | ACCESS O/M/C | PARTIAL | acceptance.spec.ts; dashboard calculations/filters outstanding |
| /intelligence | ACCESS O/M/C | PARTIAL | tabs, retained query and cashier fallback passed; embedded dashboard/assistant controls audited on their own rows |
| /smart-assistant | ACCESS O/M/C | PARTIAL | smart-assistant.spec.ts; preserved deep shard pending |
| /sales | ACCESS O/M/C | PARTIAL | acceptance.spec.ts payment methods/recovery |
| /sales/history | ACCESS O/M/C | PENDING | filters, returns, reversal, exports |
| /sales/history/[id] | ACCESS O/M/C | PENDING | line calculations, return/cancel controls |
| /products | ACCESS O/M/C | COMPLETE (current controls) | products-list-functional.spec.ts 1/1 (29.5s): totals4/active3/passive1/low2/empty1, all search/filter/reset/combined retention, all columns and reload persistence, selection operations, exact selected CSV content, labels/pricing/row/create/all6 menu links, OWNER/CASHIER costs/actions and tenant; source has no pagination/user-sort controls |
| /products/new | ACCESS O/M/C | COMPLETE (current controls) | product-create-functional.spec.ts 1/1: all fields, generated barcode, anchors, duplicate-name confirmation and existing-product links, validation/duplicate barcode/foreign category rejection, exact product/inventory/barcode persistence, back/cancel |
| /products/[id] | ACCESS O/M/C | COMPLETE (current controls) | product-detail-functional.spec.ts 1/1 (15.2s): all section anchors/product links/history link/logout, exact prices/stock/history and tenant not-found; VAT basis defect fixed and independently reviewed: profit4.50/margin51.43%/markup105.88%/stock profit56.25 |
| /products/[id]/edit | ACCESS O/M/C | COMPLETE (current controls) | product-edit-functional.spec.ts 1/1 (15.3s): all fields, both preview modes5.50/6.29/invalid discount, package/profile/anchor/back/cancel links, activation and package locks, unpackaged unit change, exact inventory/barcodes/audit; product-edit-scope.test.ts2/2 direct action integration with real auth DB lookup and mocked session/navigation: OWNER/MANAGER allowed, CASHIER/foreign/stale denied with unchanged snapshots (not HTTP replay evidence) |
| /products/[id]/stock | ACCESS O/M/C | COMPLETE (current controls) | product-stock-functional.spec.ts 2/2: LEGACY KG10→12.5→11.25→9.75, exact movements/waste audit/no journal, invalid precision/OTHER note/stale count; ACTIVE10/value50→8/value40→10/value52/avg5.20, exact153/689 and153/397 journals, insufficient/no-change checks and confirmed cost; visible history rows, all anchors/back and purchase navigation verified |
| /products/[id]/packages | ACCESS O/M/C | COMPLETE (current controls) | product-packages-functional.spec.ts 1/1 (13.5s): exact6.5 KG factor/barcode, idempotent create/conflicts/invalid factor/barcode/20-barcode limit, archive/enable, inactive product restriction, foreign package mutation rejected, stock/base unit unchanged, back link |
| /products/[id]/supplier-prices | ACCESS O/M/C | COMPLETE (current controls) | product-supplier-prices-functional.spec.ts 1/1 (5.7s): read-only page has no CRUD/filter controls; exact latest/prior net costs/change25%/saving0.50, 90-day/future/unit/inactive/tenant exclusion, both supplier links/back, empty purchase link, foreign/stale not-found |
| /products/import | ACCESS O/M/C | PARTIAL | party-opening.spec.ts CSV preview/opening; all import modes outstanding |
| /products/analysis | ACCESS O/M/C | PENDING | filters, values, recommendation actions |
| /products/labels | ACCESS O/M/C | PENDING | selection, layout, print |
| /products/counts | ACCESS O/M/C | PARTIAL | stock-counts-functional.spec.ts LEGACY create/category/empty list and ACTIVE create passed; invalid/foreign category/title, actual list links/back outstanding |
| /products/counts/[id] | ACCESS O/M/C | PARTIAL | LEGACY6.4s: upper/lower barcode search (fixed), line save/stale/recount/version, CSV−1 safely escaped, cancel/no stock write; ACTIVE2.0s: approve qty10→12/value50→62/avg5.166667 and153/397 journal; negative confirmations/roles/foreign/readonly/back controls outstanding |
| /products/campaigns | ACCESS O/M/C | PARTIAL | campaigns-functional.spec.ts 2/2 (14.8s): create product/category, edit, toggles, scope/value/minimum/date rejection; actual offer30−6−1=23 and expired29/foreign400; remaining two kinds/cap/priority/foreign mutation/cancel controls delegated |
| /products/pricing | ACCESS O/M/C | COMPLETE (current controls) | product-pricing-functional.spec.ts 1/1 (8.5s): actual preview/apply, category+supplier intersection, independent VATnet margin avg8→12.80/fallback10→16, all rounding steps incl12.80→13, unknowncost skip, missing reason/confirm reject/no writes, exact prices/audits, stale/foreign/invalidmargin100/101-product rejection and back |
| /categories | ACCESS O/M/C | COMPLETE (current controls) | categories-functional.spec.ts 1/1: CRUD, duplicate/invalid input, search/no-results/clear, independent counts, linked-product delete protection, foreign ID tampering, back/logout |
| /customers | ACCESS O/M/C | COMPLETE (current controls) | customers-functional.spec.ts1/1(15.3s): create exact persisted values/normalized email, duplicate contacts distinct, name/phone/email/empty search/clear, actual directory anchor/rowlink, validation/no writes, OWNER/MANAGER/CASHIER and tenant; foreign hidden customerId edit POST rejected with both stores unchanged |
| /customers/[id] | ACCESS O/M/C | PARTIAL | customers-functional.spec.ts: exact balance/contact edit/credit terms and invalid-term no-write, OWNER/MANAGER/CASHIER boundaries; duplicate creditTerms alert fixed; payment/archive/statement/advance workflows still open |
| /suppliers | ACCESS O/M/C | PENDING | create/edit/filter |
| /suppliers/[id] | ACCESS O/M/C | PENDING | payment channels, returns, statement |
| /purchases | ACCESS O/M/C | PARTIAL | purchase-retry.spec.ts; all purchase controls outstanding |
| /purchases/orders | ACCESS O/M/C | PARTIAL | procurement.spec.ts approve/partial receipt/cancel/return |
| /cash | ACCESS O/M/C | PARTIAL | acceptance.spec.ts; full expense/session audit outstanding |
| /cash/plan | ACCESS O/M/C | COMPLETE (current controls) | cash-plan-functional.spec.ts 1/1: goals create/update/invalid ratio, category budgets/flags, drafts, month/category filters, history, foreign rejection; planned170/spent48/remaining122, break-even and overrun33 |
| /accounting | ACCESS O/M/C | PARTIAL | stale form session denial; full transition/positions/reports outstanding |
| /accounting/backups | ACCESS O/M/C | COMPLETE (local controls) | backup-status-functional.spec.ts 1/1: empty/valid/invalid metadata, counts2/restore1, archive-vs-restore distinction, sanitized failures, back link; no real archive/restore/scheduler acceptance |
| /reports | ACCESS O/M/C | PENDING | filters and independent report values |
| /insights | ACCESS O/M/C | PENDING | periods, categories, independent values |
| /staff | ACCESS O/M/C | COMPLETE (current controls) | staff-functional.spec.ts 1/1: create both roles, invalid/duplicate inputs, role/status updates, authVersion/session revocation, re-login, manager permissions, owner/foreign mutation rejection and exact audit trail |
| /pos-devices | ACCESS O/M/C redirect | PENDING | redirect retained; hardware acceptance separate |
| /pos-devices/history | ACCESS O/M/C | PENDING | filters and historical data scope |
| /offline-setup | ACCESS O/M/C redirect | PENDING | retired onboarding; supported flow/hardware separate |
| /pos-offline | ACCESS O/M/C redirect | PENDING | supported static offline workflow separate |
| /offline | ACCESS public | COMPLETE (current controls) | public-pages-functional.spec.ts reconnect button, root navigation and login destination; caching/hardware separately tested |
| /login | ACCESS | PARTIAL | real login for all browser scenarios |
| /register | ACCESS public | PARTIAL | native validation, trim-invalid server action, malformed resend, field controls and login link; successful mail workflow open |
| /forgot-password | ACCESS | PARTIAL | account-neutral confirmation |
| /reset-password | ACCESS | PARTIAL | one-use token and password persistence |
| /verify-email | ACCESS public | PARTIAL | invalid/missing/query token, retry/new-link navigation; valid/expired/replay open |
| /urun-ara | ACCESS public | PARTIAL (MOCKED API UI) | input, submit/loading, results/links, empty/error/retry; provider contract not inferred |

### Non-page gates

- PostgreSQL concurrency: verified in Sprint 1; do not rerun without relevant code change.
- PostgreSQL migration compatibility: separate isolated run passed in Sprint 2 (1/1). The Sprint 1 `--testNamePattern=PostgreSQL` excluded it by name; it was not a failing or disabled test.
- Handler authorization matrix and role shard results: Sprint 2 checkpoint; route acceptance is not positive business-semantics acceptance.
- Physical hardware, real provider credentials, production rollout: separate acceptance tasks, not locally completed.

## Handler authorization matrix (18 routes / 19 explicit methods)

O/M/C = OWNER/MANAGER/CASHIER. `PASS` here is authorization and scope evidence, not complete functional/provider acceptance. Evidence: independent `workspace <ROLE> access` browser shards, 208 denial combinations plus signed-in checks; valid credential business semantics are separately tracked.

| Route / methods | Authorization contract | Dynamic evidence | Remaining functional gap |
|---|---|---|---|
| /accounting/books GET | O/M; C redirects | PASS roles + invalid sessions | full CSV/ledger controls |
| /accounting/trial-balance GET | O/M; C redirects | PASS roles + invalid sessions | independent period report values |
| /customers/[id]/statement GET | O/M; C redirects; foreign 404 | PASS roles/tenant/sessions | negative balance browser CSV/print |
| /suppliers/[id]/statement GET | O/M; C redirects; foreign 404 | PASS roles/tenant/sessions | negative balance browser CSV/print |
| /products/counts/[id]/export GET | O/M; C redirects | PASS roles/sessions/corrupt foreign relation/CSV formula escape | full count workflow |
| /reports/export GET | O/M; C 401 | PASS roles/sessions | all report modes/independent values |
| /api/auth/[...nextauth] GET, POST | public framework auth/CSRF | PASS session GET + real login callback POST | complete CSRF failure matrix |
| /api/barkodoku/search GET | O/M/C verified session | PASS missing barcode 400 + invalid sessions 401 | mock upstream success/failure; no paid calls |
| /api/customers/search GET | O/M/C verified session | PASS exact own customer + foreign exclusion + invalid sessions | pagination/rate-limit edges |
| /api/nekaca/search GET | public query validation/quota | PASS invalid/oversized query 400 | mock upstream success/failure |
| /api/offline/catalog GET | O/M/C verified session | PASS own product only + invalid sessions | full catalog/version/price semantics |
| /api/offline/device-status POST | device signature, not cookie role | PASS signed HTTP status and revoked credential list; malformed/oversize | physical onboarding separate |
| /api/offline/sales POST | O/M/C verified session + sale scope | PASS cookie roles/session denial + valid sale/replay + foreign store/seller 403; stock/cash/journal exact | remaining tender/error branches |
| /api/offline/sealed-sales POST | signed authorization, not cookie role | PASS valid seller despite different online user; replay, foreign store 400, revoked REVIEW 409 | physical offline restart separate |
| /api/pos-health GET | public health | PASS 204 | none for authorization contract |
| /api/products/search GET | O/M; C 403 | PASS roles/own barcode/foreign exclusion/invalid sessions | remaining search/filter edges |
| /api/purchases/products/search GET | O/M; C 401 | PASS roles/own result/foreign exclusion/invalid sessions | package mapping/search edges |
| /api/sales/campaign-offer POST | O/M/C verified session; products scoped | PASS roles + 2 × 12.50 − 1.00 = 24.00 + foreign 400 + malformed/oversize | campaign precedence/expiry business tests |

Authorization contract exercised: **18/18 handler routes, 19/19 methods** (including real NextAuth POST). Full handler functional acceptance remains PARTIAL; provider behavior, full CSRF combinations and every branch are not implied by this authorization gate. Valid credential checks are proven by `offline-handler-authorization.spec.ts` (1/1, 8.1 seconds), not inferred from malformed requests.

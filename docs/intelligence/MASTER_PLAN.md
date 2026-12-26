# AKILLI BAKKAL INTELLIGENCE
## Ultimate Engineering & Final Acceptance

Started: 2026-12-26
Branch: local-guncel
Baseline HEAD: 8c6b7c2

## Objective

Complete and validate the existing intelligence system.
Do not rewrite working features or expand scope unnecessarily.

## Sources of truth

- AGENTS.md
- .agents/README.md
- .agents/smart-assistant-v4-discovery.md
- MASTER_PROGRESS.md
- Existing implementation and executable tests
- Original Ultimate Completion & Final Acceptance requirements

## Phases

| ID | Phase | Status |
|---|---|---|
| 00 | Recovery & Baseline | COMPLETE (user accepted) |
| 01 | Financial Integrity / project-wide functional audit | IN_PROGRESS |
| 02 | Security & Data Integrity | PENDING |
| 03 | Unified Intelligence | PENDING |
| 04 | Financial Intelligence | PENDING |
| 05 | Inventory Intelligence | PENDING |
| 06 | Procurement Intelligence | PENDING |
| 07 | Advanced Predictive Intelligence | PENDING |
| 08 | Conversational Intelligence | PENDING |
| 09 | Decision Lifecycle | PENDING |
| 10 | Performance Engineering | PENDING |
| 11 | Signature Edition UI/UX | PENDING |
| 12 | Final Acceptance | PENDING |

## Engineering workflow

1. Inspect existing implementation.
2. Identify evidence-based gaps.
3. Establish regression tests.
4. Apply minimal targeted changes.
5. Run relevant validation.
6. Verify acceptance criteria.
7. Record evidence and remaining risks.

## Safety boundaries

- No live Supabase access.
- No production migration, reset or seed.
- No schema changes without explicit approval.
- No paid AI, external AI API or Ollama.
- No unauthorized commit, push or deployment.
- Preserve all existing user changes.
- No destructive Git operations.
- No weakened security or skipped failing tests.
- Preserve POS and offline sales behavior.
- SKT/PARTI/FEFO remains out of scope.
- Do not fabricate business data or test evidence.

## Provisional performance targets

- 20,000 synthetic products.
- 100,000+ synthetic stock movements.
- Assistant initial screen P95 below 1500 ms.
- Business question P95 below 500 ms.
- Core query count target: 20 or fewer.
- Financial reconciliation difference: 0.00 TRY.
- Zero duplicate financial transactions.
- Zero unauthorized cross-store access.
- No material POS performance regression.

Targets require reproducible baseline measurements.
Correctness takes priority over query count and speed.

## Acceptance

COMPLETE requires implementation and test evidence.
PARTIAL indicates missing implementation or validation.
BLOCKED requires an explicit reason and remaining work.
Historical test results are not current acceptance evidence.

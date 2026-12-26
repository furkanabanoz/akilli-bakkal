# Engineering Decision Log

## 2026-12-26

- Continue existing implementation, not a rewrite.
- Prioritize financial correctness and integration.
- Work incrementally with targeted regression tests.
- Preserve existing user changes.
- Use isolated synthetic PostgreSQL data only.
- Performance targets are provisional until measured.
- No production deployment or schema changes authorized.


## 2026-12-26 - Baseline decisions

- Use disposable real PostgreSQL for financial acceptance.
- Keep existing application changes intact.
- Do not use production Supabase for testing.
- Do not disable test isolation for speed.
- Prioritize financial correctness before new features.
- Carry missing original requirement mapping as an open blocker.
- Defer full-page performance acceptance to Phase 10.

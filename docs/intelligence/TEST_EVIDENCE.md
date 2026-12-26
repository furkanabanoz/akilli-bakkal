# Test Evidence

## Phase 00.1

- TypeScript: PASS (2026-12-26)
- Local branch: local-guncel
- HEAD: 8c6b7c2
- Ahead of local upstream reference: 19 commits

## Phase 00.2

- Git bundle verification: PASS
- Source archive integrity: PASS
- Verified source files: 768
- Excluded files: 31
- Git references: 56
- Working tree status unchanged: PASS
- Full restore drill: NOT RUN
- Checkpoint: akilli-bakkal-checkpoints/20261226-000211

Current unit, integration, E2E and performance
acceptance runs remain pending.


## Phase 00 - Verified baseline - 2026-12-26

- TypeScript: PASS (2.00s).
- Unit tests: 474/474, 49 files, PASS (1.40s).
- PostgreSQL integration: 152/152 selected tests, PASS (12.08s).
- Migration compatibility: 1/1, PASS (1.59s).
- Clean database migrations: 47/47, PASS (1.88s).
- Total successful tests: 627.
- PostgreSQL 18.6 disposable local instance.
- Database name, port, host and data directory verified.
- Test servers stopped successfully.
- Production database not targeted.
- No application source changes during baseline verification.
- Browser tests and production build not rerun in this baseline.
- PostgreSQL concurrent client.query deprecation remains open.

# Performance Baseline

Status: PENDING

Historical observations are not current measurements.

Measure:
- Query count and query duration
- End-to-end screen latency
- P50 and P95
- Memory usage
- 20,000 product dataset
- 100,000+ stock movements
- Snapshot consistency
- POS regression
- PostgreSQL concurrency warnings

Record dataset, environment and measurement method.


## Phase 00 - Measured baseline - 2026-12-26

Local PostgreSQL 18.6, synthetic data.

| POS callers | Samples | P50 ms | P95 ms | P99 ms |
|---|---:|---:|---:|---:|
| 1 | 10 | 8.67 | 12.05 | 12.05 |
| 2 | 20 | 10.13 | 14.93 | 15.44 |
| 5 | 50 | 13.53 | 17.76 | 18.79 |
| 10 | 100 | 20.77 | 29.40 | 31.19 |

Assistant catalog demand, 20,000 products:
- Samples: 20.
- P50: 12.18 ms.
- P95: 15.18 ms.
- Maximum: 15.52 ms.

These are server-side component measurements.
Full assistant page latency, memory and query count
remain unverified in the current baseline.

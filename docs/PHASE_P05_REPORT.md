# P05 — Platform administration

**Status — VERIFIED locally on 2026-12-11.**

Platform administrators can search the subscriber directory, see real usage counts, suspend and restore tenant access, control onboarding, configure plans and limits, set tenant feature access, and open and progress internal support cases. The console shows live PostgreSQL and Redis readiness and an append-only operator audit history.

The additive platform migration preserves tenant records. The PostgreSQL operator role reads selected organization metadata and aggregate inputs. Tests verified direct denial of full company fields and identity emails. Platform sessions cannot act as tenant sessions.

## Verification

- Frozen install, Prisma generation, lint, strict typechecking, all builds and six Jest tests passed. Corrected the SQL formatting that interrupted the first migration attempts, marked the failed transactions as rolled back, and applied the reviewed migration without resetting data.
- Prisma found no drift in the ERP database. The migration was also applied to the verification schema.
- The clean end-to-end run passed all 21 tests and the BullMQ connection check. It exercised the operator console, tenant lifecycle, concurrent plan capacity, feature assignment, onboarding guard, support transitions and transactional audits.

Prices, payment processing, public subscription registration and production administration remain later gates. [Platform operations API](api/PLATFORM.md)

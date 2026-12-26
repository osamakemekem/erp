# ADR 002 — Tenant boundaries

Accepted design for P03. Use PostgreSQL with explicit tenant/company keys, RLS and application authorization. The shared database supports one migration path. Per-tenant databases would raise migration and monitoring overhead. Isolation tests are required before tenant data goes live.
